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
import { WaitlistService } from './waitlist.service';

@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Post()
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  join(@Body() body: unknown) {
    return this.waitlist.join(body);
  }

  /** The confirm button on the waitlist page. The email link itself changes nothing. */
  @Post('confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async confirm(@Body() body: unknown) {
    const token = (body as { token?: unknown } | null)?.token;
    if (!(await this.waitlist.confirm(token)))
      throw new BadRequestException(
        'That confirmation link did not work. Join again to get a new one.',
      );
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
