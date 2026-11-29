/** X's answer for spent credits (402), a rate limit (429) or trouble on its side. */
export class XApiBusyError extends Error {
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
/** Bad credentials or a suspended app: cards are unavailable until fixed. */
export class XApiUnavailableError extends Error {}
/** The account no longer exists or is suspended. */
export class XApiNotFoundError extends Error {}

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
    const body = await this.get<{
      data?: {
        id: string;
        username: string;
        name: string;
        description?: string;
        profile_image_url?: string;
        protected?: boolean;
      };
    }>(`users/${encodeURIComponent(userId)}`, {
      'user.fields': 'description,profile_image_url,protected',
    });
    const user = body.data;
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
    const body = await this.get<{
      data?: { id: string; text: string; created_at?: string }[];
    }>(`users/${encodeURIComponent(userId)}/tweets`, {
      max_results: String(Math.min(100, Math.max(5, max))),
      exclude: 'replies,retweets',
      'tweet.fields': 'created_at',
    });
    return (body.data ?? []).slice(0, max).map((post) => ({
      id: post.id,
      text: post.text,
      createdAt: post.created_at,
    }));
  }

  private async get<T>(path: string, query: Record<string, string>) {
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
    if (!response.ok)
      throw new XApiUnavailableError(`X answered ${response.status}`);
    return (await response.json()) as T;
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
    return undefined;
  }
}
