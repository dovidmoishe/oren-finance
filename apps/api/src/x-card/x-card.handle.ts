import { X_RESERVED_PATHS, X_USERNAME_PATTERN } from '../../types/x-card';

/** Hosts whose profile links name an X account in the first path segment. */
const PROFILE_HOSTS = /^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/i;

/**
 * The X username in what someone typed: `name`, `@name`, or an x.com / twitter.com
 * profile link (with or without a scheme, `www.` or `mobile.`, a trailing path or a
 * query). Keeps the letters' case as typed; lookups lowercase it. Undefined when the
 * input names no valid username. Pure.
 */
export function normaliseXHandle(input: string): string | undefined {
  const typed = input.trim();
  const handle = PROFILE_HOSTS.test(hostOf(typed) ?? '')
    ? accountInLink(typed)
    : typed.replace(/^@/, '');
  return handle !== undefined && X_USERNAME_PATTERN.test(handle)
    ? handle
    : undefined;
}

/** The host of a link typed with or without a scheme, or undefined for a bare name. */
function hostOf(typed: string): string | undefined {
  const match = /^(?:https?:\/\/)?([^/?#@\s]+)(?:[/?#]|$)/i.exec(typed);
  return match?.[1]?.includes('.') ? match[1] : undefined;
}

/** The account a profile or intent link names, or undefined for X's own pages. */
function accountInLink(typed: string): string | undefined {
  const first = firstPathSegment(typed);
  if (first?.toLowerCase() === 'intent') return screenName(typed);
  return first && !X_RESERVED_PATHS.includes(first.toLowerCase())
    ? first
    : undefined;
}

/** `foo` in `twitter.com/intent/user?screen_name=foo`. */
function screenName(typed: string): string | undefined {
  const query = /\?([^#]*)/.exec(typed)?.[1];
  return query
    ? (new URLSearchParams(query).get('screen_name') ?? undefined)
    : undefined;
}

/** `name` in `x.com/name/status/1?s=20`, with an optional leading `@`. */
function firstPathSegment(typed: string): string | undefined {
  const match = /^(?:https?:\/\/)?[^/?#]+\/@?([^/?#]+)/i.exec(typed);
  return match?.[1];
}
