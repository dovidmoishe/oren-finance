import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { Public } from '../auth/public.decorator';
import { WaitlistService } from './waitlist.service';

const CONFIRM_FAILED =
  'That confirmation link did not work. Join again to get a new one.';

/** Field types only; `parseWaitlist` normalizes and gives the friendly errors. */
class JoinWaitlistDto {
  @IsOptional()
  @IsString({ message: 'Enter a valid email address.' })
  email?: string;

  @IsOptional()
  @IsBoolean({ message: 'Agree to receive waitlist emails to join.' })
  consent?: boolean;

  @IsOptional()
  @IsString()
  source?: string;

  /** Honeypot: people never see it, so any value marks the sign-up as spam. */
  @IsOptional()
  @IsString()
  website?: string;
}

class ConfirmWaitlistDto {
  @IsString({ message: CONFIRM_FAILED })
  token!: string;
}

// Public: signed-out visitors join from the landing page; unsubscribe and
// confirm are authorized by the signed token they carry.
@Public()
@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Post()
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  join(@Body() body: JoinWaitlistDto) {
    return this.waitlist.join(body);
  }

  /** The confirm button on the waitlist page. The email link itself changes nothing. */
  @Post('confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async confirm(@Body() body: ConfirmWaitlistDto) {
    if (!(await this.waitlist.confirm(body.token)))
      throw new BadRequestException(CONFIRM_FAILED);
    return { ok: true };
  }

  @Get('unsubscribe/:token')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
  )
  async ask(@Param('token') token: string) {
    if (!(await this.waitlist.canUnsubscribe(token)))
      throw new NotFoundException();
    // A GET only asks, so link scanners in mail clients cannot unsubscribe anyone.
    return page(
      'Leave the Oren waitlist?',
      '<p>You will stop getting autonomous trading updates and lose your place in line.</p><form method="post"><button>Leave the waitlist</button></form>',
    );
  }

  @Post('unsubscribe/:token')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'",
  )
  async leave(@Param('token') token: string) {
    if (!(await this.waitlist.unsubscribe(token)))
      throw new NotFoundException();
    return page(
      'You left the waitlist',
      '<p>Oren will not send you waitlist emails. You can join again anytime.</p>',
    );
  }
}

function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}
