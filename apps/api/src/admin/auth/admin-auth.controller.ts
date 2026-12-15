import {
  Body,
  Controller,
  Get,
  UseInterceptors,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { IsArray, IsOptional, IsString } from 'class-validator';
import type { Request, Response } from 'express';
import { Public } from '../../auth/public.decorator';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import { AdminAuthService } from './admin-auth.service';
import { AdminNoStoreInterceptor } from './admin-no-store.interceptor';
import {
  ADMIN_COOKIE,
  ADMIN_HEADER,
  CSRF_HEADER,
  clearSessionCookie,
  readCookie,
  sessionCookie,
} from './admin-cookie';

// Field types only; the service turns missing values into its own error messages.
class AdminLoginDto {
  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  password?: string;
}

class AdminChangePasswordDto {
  @IsOptional()
  @IsString()
  currentPassword?: string;

  @IsOptional()
  @IsString()
  nextPassword?: string;
}

class AdminInviteDto {
  @IsOptional()
  @IsString()
  email?: string;

  /** Checked against the known permissions by `invitationPermissions`. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}

// Public to the user session guard: admin routes use their own cookie session,
// CSRF token and admin header marker, checked below and in AdminAuthService.
@Public()
@Controller('admin/auth')
@UseInterceptors(AdminNoStoreInterceptor)
export class AdminAuthController {
  constructor(
    private readonly auth: AdminAuthService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  @Get('session')
  session(
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Headers('cookie') cookie: string | undefined,
  ) {
    this.requireMarker(marker);
    return this.auth.session(readCookie(cookie, ADMIN_COOKIE));
  }

  @Post('session')
  @HttpCode(200)
  async login(
    @Body() body: AdminLoginDto,
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.requireMarker(marker);
    const result = await this.auth.login({
      email: body.email ?? '',
      password: body.password ?? '',
      ip: request.ip,
    });
    response.setHeader(
      'Set-Cookie',
      sessionCookie(result.sessionId, result.maxAgeSeconds, this.secure()),
    );
    return {
      mustChangePassword: result.mustChangePassword,
      csrfToken: result.csrfToken,
    };
  }

  @Post('session/logout')
  @HttpCode(204)
  async logout(
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Headers(CSRF_HEADER) csrf: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.requireMarker(marker);
    await this.auth.logout(readCookie(cookie, ADMIN_COOKIE), csrf);
    response.setHeader('Set-Cookie', clearSessionCookie(this.secure()));
  }

  @Post('password')
  @HttpCode(204)
  async password(
    @Body() body: AdminChangePasswordDto,
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Headers(CSRF_HEADER) csrf: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.requireMarker(marker);
    await this.auth.changePassword({
      sessionId: readCookie(cookie, ADMIN_COOKIE),
      csrfToken: csrf,
      currentPassword: body.currentPassword ?? '',
      nextPassword: body.nextPassword ?? '',
    });
    response.setHeader('Set-Cookie', clearSessionCookie(this.secure()));
  }

  @Get('accounts')
  accounts(
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Headers(CSRF_HEADER) csrf: string | undefined,
    @Headers('cookie') cookie: string | undefined,
  ) {
    this.requireMarker(marker);
    return this.auth.list({
      sessionId: readCookie(cookie, ADMIN_COOKIE),
      csrfToken: csrf,
    });
  }

  @Post('accounts')
  invite(
    @Body() body: AdminInviteDto,
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Headers(CSRF_HEADER) csrf: string | undefined,
    @Headers('cookie') cookie: string | undefined,
  ) {
    this.requireMarker(marker);
    return this.auth.invite({
      sessionId: readCookie(cookie, ADMIN_COOKIE),
      csrfToken: csrf,
      email: body.email ?? '',
      permissions: body.permissions ?? [],
    });
  }

  @Post('accounts/:id/revoke')
  @HttpCode(204)
  revoke(
    @Param('id') id: string,
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Headers(CSRF_HEADER) csrf: string | undefined,
    @Headers('cookie') cookie: string | undefined,
  ) {
    this.requireMarker(marker);
    return this.auth.revoke({
      sessionId: readCookie(cookie, ADMIN_COOKIE),
      csrfToken: csrf,
      accountId: id,
    });
  }

  @Post('accounts/:id/temporary-password')
  rotate(
    @Param('id') id: string,
    @Headers(ADMIN_HEADER) marker: string | undefined,
    @Headers(CSRF_HEADER) csrf: string | undefined,
    @Headers('cookie') cookie: string | undefined,
  ) {
    this.requireMarker(marker);
    return this.auth.rotateTemporary({
      sessionId: readCookie(cookie, ADMIN_COOKIE),
      csrfToken: csrf,
      accountId: id,
    });
  }

  private requireMarker(marker: string | undefined) {
    if (marker !== '1') throw new UnauthorizedException();
  }

  private secure(): boolean {
    return this.env.DEPLOYMENT_ENV !== 'development';
  }
}
