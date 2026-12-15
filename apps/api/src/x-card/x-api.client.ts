import { z } from 'zod';

/** X's answer for spent credits (402), a rate limit (429) or trouble on its side. */
export class XApiBusyError extends Error {
  override name = 'XApiBusyError';

  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }

  /** X refused for lack of prepaid credits. */
  get outOfCredits() {
    return this.status === 402;
  }
}
/** X answered in a way cards can't use: cards are unavailable for this request. */
export class XApiUnavailableError extends Error {
  override name = 'XApiUnavailableError';
}
/** X refused the bearer token (401) or the app (403): cards are off until an operator fixes it. */
export class XApiAuthError extends XApiUnavailableError {
  override name = 'XApiAuthError';

  constructor(readonly status: number) {
    super(`X answered ${status}`);
  }
}
/** The account no longer exists or is suspended. */
export class XApiNotFoundError extends Error {
  override name = 'XApiNotFoundError';
}

/**
 * True when X refused the request with a status, so it billed nothing: out of credits
 * (402), rate limited (429), trouble on its side (5xx) or a refused token (401/403).
 * A request X never answered (timeout, network error) may still have been served and
 * billed, and a 2xx X answered in an unexpected shape was billed, so neither counts.
 * A missing account is settled for a day instead, so it is not refunded either. Pure.
 */
export function unbilled(error: unknown): boolean {
  return (
    error instanceof XApiAuthError ||
    (error instanceof XApiBusyError && error.status !== undefined)
  );
}

export interface XProfile {
  id: string;
  username: string;
  name: string;
  description: string;
  /** Large (400×400) profile picture, if the account has one. */
  avatarUrl?: string;
  protected: boolean;
}

export interface XPost {
  id: string;
  text: string;
  createdAt?: string;
}

const profileResponse = z.object({
  data: z
    .object({
      id: z.string(),
      username: z.string(),
      name: z.string(),
      description: z.string().optional(),
      profile_image_url: z.string().optional(),
      protected: z.boolean().optional(),
    })
    .optional(),
  // A suspended or missing account comes back as 200 with `errors` and no `data`.
  errors: z.array(z.unknown()).optional(),
});

const postsResponse = z.object({
  data: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        created_at: z.string().optional(),
      }),
    )
    .optional(),
});

const DEFAULT_BASE_URL = 'https://api.x.com/2/';
const TIMEOUT_MS = 8_000;

/**
 * Reads public X data with the app's bearer token (pay-per-use). Each call is billed:
 * about $0.01 per profile and $0.005 per post returned, deduplicated per UTC day.
 */
export class XApiClient {
  constructor(
    private readonly bearerToken: string,
    private readonly baseUrl = DEFAULT_BASE_URL,
  ) {}

  async profile(userId: string): Promise<XProfile> {
    return this.readProfile(`users/${encodeURIComponent(userId)}`);
  }

  /**
   * The account with this username (any case). A username X doesn't know, or a
   * suspended account, throws `XApiNotFoundError`.
   */
  async profileByUsername(username: string): Promise<XProfile> {
    return this.readProfile(
      `users/by/username/${encodeURIComponent(username)}`,
    );
  }

  private async readProfile(path: string): Promise<XProfile> {
    const body = await this.get(profileResponse, path, {
      'user.fields': 'description,profile_image_url,protected',
    });
    const user = body.data;
    if (!user && body.errors?.length)
      throw new XApiNotFoundError('X returned errors instead of a profile');
    if (!user) throw new XApiUnavailableError('X returned no profile');
    return {
      id: user.id,
      username: user.username,
      name: user.name,
      description: user.description ?? '',
      avatarUrl: largeAvatar(user.profile_image_url),
      protected: Boolean(user.protected),
    };
  }

  /** The account's latest original posts, newest first (no replies or reposts). */
  async originalPosts(userId: string, max: number): Promise<XPost[]> {
    const body = await this.get(
      postsResponse,
      `users/${encodeURIComponent(userId)}/tweets`,
      {
        max_results: String(Math.min(100, Math.max(5, max))),
        exclude: 'replies,retweets',
        'tweet.fields': 'created_at',
      },
    );
    return (body.data ?? []).slice(0, max).map((post) => ({
      id: post.id,
      text: post.text,
      createdAt: post.created_at,
    }));
  }

  private async get<T>(
    schema: z.ZodType<T>,
    path: string,
    query: Record<string, string>,
  ): Promise<T> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(query))
      url.searchParams.set(key, value);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${this.bearerToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new XApiBusyError('X did not answer');
    }
    // 402: prepaid credits are spent. 429: rate limited. 5xx: X is having trouble.
    if (
      response.status === 402 ||
      response.status === 429 ||
      response.status >= 500
    )
      throw new XApiBusyError(`X answered ${response.status}`, response.status);
    if (response.status === 404)
      throw new XApiNotFoundError('X account not found');
    if (response.status === 401 || response.status === 403)
      throw new XApiAuthError(response.status);
    if (!response.ok)
      throw new XApiUnavailableError(`X answered ${response.status}`);
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success)
      throw new XApiUnavailableError('X answered in an unexpected shape');
    return parsed.data;
  }
}

/** X serves `_normal` (48 px) pictures by default; the card needs the 400 px one. */
export function largeAvatar(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'pbs.twimg.com')
      return undefined;
    parsed.pathname = parsed.pathname.replace(/_normal(\.\w+)$/, '_400x400$1');
    return parsed.href;
  } catch {
    // Documented fallback: a malformed picture URL means no picture on the card.
    return undefined;
  }
}
