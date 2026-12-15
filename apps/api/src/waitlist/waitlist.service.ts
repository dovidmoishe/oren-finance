import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  actions,
  emailShell,
  escapeHtml,
  fine,
  footerLink,
  paragraph,
} from '../notifications/email-layout';
import { NotificationConfig } from '../notifications/settings';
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

/** The sign-up form as sent; every field is checked again in `parseWaitlist`. */
export type WaitlistBody = {
  email?: unknown;
  consent?: unknown;
  source?: unknown;
  website?: unknown;
};

/** Validates the public sign-up body. The honeypot field `website` must stay empty. */
export function parseWaitlist(body: WaitlistBody | null): WaitlistInput {
  const value: WaitlistBody = body ?? {};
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

  const html = emailShell({
    origin: confirm,
    subject,
    preheader: intro,
    scene: 'garden',
    statement: 'Confirm your spot.',
    payoff: 'Then you’re in line.',
    content: [
      paragraph(escapeHtml(intro)),
      actions({ label: 'Confirm my spot', href: confirm }),
      paragraph(escapeHtml(about), 14),
      fine(`Button not working? Open this link: ${confirm}`),
    ].join(''),
    reason: ignore,
    links: [footerLink('Leave the waitlist', stop)],
  });

  return { subject, text, html };
}

@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(
    private readonly repository: WaitlistRepository,
    private readonly senviok: SenviokEmailService,
    private readonly config: NotificationConfig,
  ) {}

  /** Always answers the same way, so the form never reveals who is already on the list. */
  async join(body: WaitlistBody, now = new Date()): Promise<{ ok: true }> {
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
    const config = this.config.settings();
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
  async confirm(token: string, now = new Date()): Promise<boolean> {
    const secret = this.config.settings().secret;
    const id = secret ? waitlistTokenId(token, 'confirm', secret) : null;
    return id ? this.repository.confirm(id, now) : false;
  }

  async canUnsubscribe(token: string): Promise<string | null> {
    const secret = this.config.settings().secret;
    const id = secret ? waitlistTokenId(token, 'stop', secret) : null;
    return id && (await this.repository.exists(id)) ? id : null;
  }

  async unsubscribe(token: string, now = new Date()): Promise<boolean> {
    const id = await this.canUnsubscribe(token);
    return id ? this.repository.unsubscribe(id, now) : false;
  }
}
