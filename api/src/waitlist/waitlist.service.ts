import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { notificationSettings } from '../notifications/settings';
import { SenviokEmailService } from '../senviok/senviok.service';
import { WaitlistRepository } from './waitlist.repository';

export const WAITLIST_LIST = 'autonomous';
/** Bump when the consent wording on the sign-up form changes. */
export const WAITLIST_CONSENT_VERSION = 'autonomous-2026-11-28';
/** A pending sign-up gets at most one confirmation email in this window. */
export const WAITLIST_RESEND_MS = 10 * 60_000;

const SOURCES = new Set(['hero', 'how-it-works', 'autonomous-page', 'footer']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type WaitlistInput = { email: string; source: string; spam: boolean };

/** Validates the public sign-up body. The honeypot field `website` must stay empty. */
export function parseWaitlist(body: unknown): WaitlistInput {
  const value = (body ?? {}) as Record<string, unknown>;
  const email =
    typeof value.email === 'string' ? value.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !EMAIL.test(email))
    throw new BadRequestException('Enter a valid email address.');
  if (value.consent !== true)
    throw new BadRequestException('Agree to receive waitlist emails to join.');
  const source =
    typeof value.source === 'string' && SOURCES.has(value.source)
      ? value.source
      : 'web';
  const spam = typeof value.website === 'string' && value.website.length > 0;
  return { email, source, spam };
}

type Purpose = 'confirm' | 'stop';

export function waitlistToken(id: string, purpose: Purpose, secret: string) {
  return `${id}.${createHmac('sha256', secret).update(`waitlist-v1-${purpose}-${id}`).digest('base64url')}`;
}

export function waitlistTokenId(
  token: string,
  purpose: Purpose,
  secret: string,
): string | null {
  const match = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.[\w-]{43}$/i.exec(
    token,
  );
  if (!match) return null;
  const expected = waitlistToken(match[1], purpose, secret);
  return timingSafeEqual(Buffer.from(expected), Buffer.from(token))
    ? match[1]
    : null;
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  );
}

/**
 * The confirmation email, as text and HTML. Some providers and clients show an
 * empty body for text-only messages, so both are always sent, like the Morning Brief.
 */
export function waitlistEmail(confirm: string, stop: string) {
  const subject = 'Confirm your spot on the Oren waitlist';
  const intro =
    'Thanks for joining the waitlist for autonomous trading on Oren. Confirm your email to keep your place in line.';
  const about =
    'Autonomous trading is coming soon. You set the rules, and your agent trades only within them. We invite people in batches, in the order they joined, and will email you when it is your turn.';
  const ignore =
    'If you did not sign up, ignore this email and you will not hear from us again.';
  const text = [
    'Thanks for joining the waitlist for autonomous trading on Oren.',
    'Confirm your email to keep your place in line:',
    confirm,
    about,
    ignore,
    `Leave the waitlist: ${stop}`,
  ].join('\n\n');

  const logo = new URL('/oren-email-mark.png', confirm).href;
  // Layout tables and inline styles keep the layout intact in email clients.
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f9f9f7;color:#120f0b;font-family:Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(intro)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f9f9f7"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e5dfd6;border-radius:20px">
<tr><td style="padding:30px 28px 8px">
<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="padding-right:9px"><img src="${escapeHtml(logo)}" alt="" width="30" height="30" style="display:block;border:0"></td><td style="font-size:15px;font-weight:700;letter-spacing:2.4px;color:#120f0b">OREN</td></tr></table>
</td></tr>
<tr><td style="padding:18px 28px 30px">
<h1 style="margin:0;font-size:28px;line-height:1.15;font-weight:600;letter-spacing:-0.8px;color:#120f0b">Confirm your spot.</h1>
<p style="margin:12px 0 0;font-size:15px;line-height:1.6;color:#474139">${escapeHtml(intro)}</p>
<a href="${escapeHtml(confirm)}" style="display:inline-block;margin-top:22px;background:#120f0b;color:#ffffff;border-radius:999px;padding:13px 22px;font-size:15px;font-weight:700;text-decoration:none">Confirm my spot</a>
<p style="margin:22px 0 0;font-size:14px;line-height:1.6;color:#6f685e">${escapeHtml(about)}</p>
<p style="margin:14px 0 0;font-size:13px;line-height:1.6;color:#6f685e">${escapeHtml(ignore)}</p>
<p style="margin:14px 0 0;font-size:12px;line-height:1.5;color:#8a8378;overflow-wrap:anywhere">Button not working? Open this link: <a href="${escapeHtml(confirm)}" style="color:#5d4b89">${escapeHtml(confirm)}</a></p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #efe9df;font-size:12px;line-height:1.6;color:#8a8378"><a href="${escapeHtml(stop)}" style="color:#8a8378">Leave the waitlist</a></td></tr>
</table></td></tr></table></body></html>`;

  return { subject, text, html };
}

@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(
    private readonly repository: WaitlistRepository,
    private readonly senviok: SenviokEmailService,
  ) {}

  /** Always answers the same way, so the form never reveals who is already on the list. */
  async join(body: unknown, now = new Date()): Promise<{ ok: true }> {
    const input = parseWaitlist(body);
    if (input.spam) return { ok: true };
    const row = await this.repository.upsert({
      list: WAITLIST_LIST,
      email: input.email,
      source: input.source,
      consentVersion: WAITLIST_CONSENT_VERSION,
    });
    if (row.status === 'confirmed') return { ok: true };
    if (row.status === 'unsubscribed')
      await this.repository.reopen(
        row.id,
        input.source,
        WAITLIST_CONSENT_VERSION,
        now,
      );
    else if (
      !row.created &&
      row.confirmationSentAt &&
      now.getTime() - row.confirmationSentAt.getTime() < WAITLIST_RESEND_MS
    )
      return { ok: true };
    // Sent after the reply, so response time does not reveal whether an email was sent.
    void this.sendConfirmation(row.id, input.email, now);
    return { ok: true };
  }

  private async sendConfirmation(id: string, email: string, now: Date) {
    const config = notificationSettings();
    // Same safety rules as other Oren email: never from a preview unless it is
    // pinned to the fixture recipient.
    if (
      !config.enabled ||
      !config.origin ||
      !config.apiOrigin ||
      !config.secret ||
      (config.fixture && email !== config.fixtureRecipient)
    ) {
      this.logger.warn('Waitlist email is not configured; sign-up stored');
      return;
    }
    // The confirm link opens the waitlist page, where a click confirms. Mail scanners
    // that open links never press the button, so they cannot confirm anyone.
    const message = waitlistEmail(
      `${config.origin}/autonomous?confirm=${waitlistToken(id, 'confirm', config.secret)}#join`,
      `${config.apiOrigin}/api/waitlist/unsubscribe/${waitlistToken(id, 'stop', config.secret)}`,
    );
    try {
      await this.senviok.sendEmail({ to: email, ...message });
      await this.repository.markSent(id, now);
    } catch (error) {
      // The sign-up is stored; the person can submit again to retry the email.
      this.logger.error(
        `Waitlist confirmation email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Confirms a pending sign-up from the button on the waitlist page. */
  async confirm(token: unknown, now = new Date()): Promise<boolean> {
    const secret = notificationSettings().secret;
    const id =
      secret && typeof token === 'string'
        ? waitlistTokenId(token, 'confirm', secret)
        : null;
    return id ? this.repository.confirm(id, now) : false;
  }

  async canUnsubscribe(token: string): Promise<string | null> {
    const secret = notificationSettings().secret;
    const id = secret ? waitlistTokenId(token, 'stop', secret) : null;
    return id && (await this.repository.exists(id)) ? id : null;
  }

  async unsubscribe(token: string, now = new Date()): Promise<boolean> {
    const id = await this.canUnsubscribe(token);
    return id ? this.repository.unsubscribe(id, now) : false;
  }
}
