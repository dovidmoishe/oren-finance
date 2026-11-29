import { BadRequestException } from '@nestjs/common';
import type { SenviokEmailService } from '../senviok/senviok.service';
import { WaitlistRepository } from './waitlist.repository';
import {
  WAITLIST_RESEND_MS,
  WaitlistService,
  parseWaitlist,
  waitlistEmail,
  waitlistToken,
  waitlistTokenId,
} from './waitlist.service';

const SECRET = 'x'.repeat(40);
const ID = '0b8f9c1e-6a7d-4f3b-9e2a-1c5d7e9f0a12';
const ENV = {
  NOTIFICATION_APP_ORIGIN: 'https://oren.finance',
  NOTIFICATION_API_ORIGIN: 'https://api.oren.finance',
  NOTIFICATION_UNSUBSCRIBE_SECRET: SECRET,
};

/** Confirmation email goes out after `join` replies; let it finish. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup(
  row: Partial<Awaited<ReturnType<WaitlistRepository['upsert']>>> = {},
) {
  const repository = {
    upsert: jest.fn().mockResolvedValue({
      id: ID,
      status: 'pending',
      confirmationSentAt: null,
      created: true,
      ...row,
    }),
    reopen: jest.fn(),
    markSent: jest.fn(),
    confirm: jest.fn().mockResolvedValue(true),
    exists: jest.fn().mockResolvedValue(true),
    unsubscribe: jest.fn().mockResolvedValue(true),
  };
  const senviok = {
    sendEmail: jest.fn<Promise<unknown>, [{ to: string; text: string }]>(),
  };
  senviok.sendEmail.mockResolvedValue({});
  const service = new WaitlistService(
    repository as never,
    senviok as unknown as SenviokEmailService,
  );
  return { repository, senviok, service };
}

const saved = { ...process.env };
beforeEach(() => {
  process.env = { ...saved, ...ENV };
  delete process.env.DEPLOYMENT_ENV;
  delete process.env.NOTIFICATION_FIXTURE_MODE;
});
afterAll(() => {
  process.env = saved;
});

describe('parseWaitlist', () => {
  it('normalises the email and keeps only known sources', () => {
    expect(
      parseWaitlist({
        email: '  Dave@Example.COM ',
        consent: true,
        source: 'hero',
      }),
    ).toEqual({ email: 'dave@example.com', source: 'hero', spam: false });
    expect(
      parseWaitlist({ email: 'a@b.co', consent: true, source: 'https://evil' })
        .source,
    ).toBe('web');
  });

  it('rejects a bad email or missing consent', () => {
    expect(() => parseWaitlist({ email: 'nope', consent: true })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseWaitlist({ email: `${'a'.repeat(250)}@b.co`, consent: true }),
    ).toThrow(BadRequestException);
    expect(() => parseWaitlist({ email: 'a@b.co' })).toThrow(
      BadRequestException,
    );
    expect(() => parseWaitlist({ email: 'a@b.co', consent: 'yes' })).toThrow(
      BadRequestException,
    );
  });

  it('flags the honeypot field', () => {
    expect(
      parseWaitlist({ email: 'a@b.co', consent: true, website: 'x' }).spam,
    ).toBe(true);
  });
});

describe('waitlist tokens', () => {
  it('round-trip per purpose and reject tampering', () => {
    const confirm = waitlistToken(ID, 'confirm', SECRET);
    expect(waitlistTokenId(confirm, 'confirm', SECRET)).toBe(ID);
    expect(waitlistTokenId(confirm, 'stop', SECRET)).toBeNull();
    expect(waitlistTokenId(confirm, 'confirm', 'y'.repeat(40))).toBeNull();
    expect(
      waitlistTokenId(`${confirm.slice(0, -1)}A`, 'confirm', SECRET),
    ).toBeNull();
    expect(waitlistTokenId('garbage', 'confirm', SECRET)).toBeNull();
  });
});

describe('WaitlistService.join', () => {
  it('stores the sign-up and emails signed confirm and leave links', async () => {
    const { repository, senviok, service } = setup();
    const now = new Date('2026-11-28T12:00:00Z');
    await expect(
      service.join({ email: 'a@b.co', consent: true, source: 'hero' }, now),
    ).resolves.toEqual({ ok: true });
    await flush();
    expect(repository.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        list: 'autonomous',
        email: 'a@b.co',
        source: 'hero',
      }),
    );
    const [[sent]] = senviok.sendEmail.mock.calls as [
      [{ to: string; text: string }],
    ];
    expect(sent.to).toBe('a@b.co');
    expect(sent.text).toContain(
      `https://oren.finance/autonomous?confirm=${waitlistToken(ID, 'confirm', SECRET)}#join`,
    );
    expect(sent.text).toContain(
      `https://api.oren.finance/api/waitlist/unsubscribe/${waitlistToken(ID, 'stop', SECRET)}`,
    );
    expect(repository.markSent).toHaveBeenCalledWith(ID, now);
  });

  it('drops honeypot submissions without touching the database', async () => {
    const { repository, senviok, service } = setup();
    await expect(
      service.join({ email: 'a@b.co', consent: true, website: 'spam' }),
    ).resolves.toEqual({ ok: true });
    expect(repository.upsert).not.toHaveBeenCalled();
    expect(senviok.sendEmail).not.toHaveBeenCalled();
  });

  it('answers the same for confirmed emails and does not email them again', async () => {
    const { senviok, service } = setup({ status: 'confirmed', created: false });
    await expect(
      service.join({ email: 'a@b.co', consent: true }),
    ).resolves.toEqual({ ok: true });
    expect(senviok.sendEmail).not.toHaveBeenCalled();
  });

  it('resends a pending confirmation only after the resend window', async () => {
    const now = new Date('2026-11-28T12:00:00Z');
    const recent = setup({
      created: false,
      confirmationSentAt: new Date(now.getTime() - 60_000),
    });
    await recent.service.join({ email: 'a@b.co', consent: true }, now);
    await flush();
    expect(recent.senviok.sendEmail).not.toHaveBeenCalled();
    const old = setup({
      created: false,
      confirmationSentAt: new Date(now.getTime() - WAITLIST_RESEND_MS - 1),
    });
    await old.service.join({ email: 'a@b.co', consent: true }, now);
    await flush();
    expect(old.senviok.sendEmail).toHaveBeenCalledTimes(1);
  });

  it('reopens an unsubscribed email that signs up again', async () => {
    const { repository, senviok, service } = setup({
      status: 'unsubscribed',
      created: false,
    });
    const now = new Date('2026-11-28T12:00:00Z');
    await service.join(
      { email: 'a@b.co', consent: true, source: 'footer' },
      now,
    );
    await flush();
    // Back of the line: the rejoin time replaces the original sign-up time.
    expect(repository.reopen).toHaveBeenCalledWith(
      ID,
      'footer',
      expect.any(String),
      now,
    );
    expect(senviok.sendEmail).toHaveBeenCalledTimes(1);
  });

  it('never emails from a preview unless pinned to the fixture recipient', async () => {
    process.env.DEPLOYMENT_ENV = 'preview';
    const preview = setup();
    await preview.service.join({ email: 'a@b.co', consent: true });
    await flush();
    expect(preview.repository.upsert).toHaveBeenCalled();
    expect(preview.senviok.sendEmail).not.toHaveBeenCalled();

    process.env.NOTIFICATION_FIXTURE_MODE = 'true';
    process.env.NOTIFICATION_FIXTURE_RECIPIENT = 'qa@oren.finance';
    const other = setup();
    await other.service.join({ email: 'a@b.co', consent: true });
    await flush();
    expect(other.senviok.sendEmail).not.toHaveBeenCalled();
    const fixture = setup();
    await fixture.service.join({ email: 'qa@oren.finance', consent: true });
    await flush();
    expect(fixture.senviok.sendEmail).toHaveBeenCalledTimes(1);
  });

  it('keeps the sign-up when the email provider fails', async () => {
    const { repository, senviok, service } = setup();
    senviok.sendEmail.mockRejectedValueOnce(new Error('down'));
    await expect(
      service.join({ email: 'a@b.co', consent: true }),
    ).resolves.toEqual({ ok: true });
    await flush();
    expect(senviok.sendEmail).toHaveBeenCalledTimes(1);
    expect(repository.markSent).not.toHaveBeenCalled();
  });
});

describe('WaitlistService confirm and leave', () => {
  it('confirms only with a valid confirm token', async () => {
    const { repository, service } = setup();
    await expect(
      service.confirm(waitlistToken(ID, 'confirm', SECRET)),
    ).resolves.toBe(true);
    expect(repository.confirm).toHaveBeenCalledWith(ID, expect.any(Date));
  });

  it('rejects forged links, stop tokens, and unsubscribed rows', async () => {
    const { repository, service } = setup();
    await expect(service.confirm('nope')).resolves.toBe(false);
    await expect(service.confirm(undefined)).resolves.toBe(false);
    await expect(
      service.confirm(waitlistToken(ID, 'stop', SECRET)),
    ).resolves.toBe(false);
    expect(repository.confirm).not.toHaveBeenCalled();
    repository.confirm.mockResolvedValueOnce(false);
    await expect(
      service.confirm(waitlistToken(ID, 'confirm', SECRET)),
    ).resolves.toBe(false);
  });

  it('unsubscribes only with a valid stop token', async () => {
    const { repository, service } = setup();
    await expect(
      service.unsubscribe(waitlistToken(ID, 'confirm', SECRET)),
    ).resolves.toBe(false);
    await expect(
      service.unsubscribe(waitlistToken(ID, 'stop', SECRET)),
    ).resolves.toBe(true);
    expect(repository.unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('waitlistEmail', () => {
  it('stays plain: no dashes, no hype, a leave link', () => {
    const { subject, text } = waitlistEmail(
      'https://c.example',
      'https://s.example',
    );
    expect(subject).toBe('Confirm your spot on the Oren waitlist');
    expect(text).not.toMatch(/—|revolutionary|guarantee|profit/i);
    expect(text).toContain('Leave the waitlist: https://s.example');
  });

  it('always sends an HTML body with an escaped confirm button and leave link', () => {
    const confirm = 'https://oren.finance/autonomous?confirm=abc&x=1#join';
    const { html } = waitlistEmail(confirm, 'https://api.oren.finance/stop');
    expect(html).toContain(
      'href="https://oren.finance/autonomous?confirm=abc&amp;x=1#join"',
    );
    expect(html).toContain('Confirm my spot');
    expect(html).toContain('href="https://api.oren.finance/stop"');
    expect(html).toContain('https://oren.finance/oren-email-mark.png');
    expect(html).not.toMatch(/—|revolutionary|guarantee|profit/i);
  });
});
