/** Telegram's limit for one message. */
export const TELEGRAM_MAX_TEXT = 4096;

const LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/** `[text](url)` → `text (url)`, with app paths made absolute. A path with no origin keeps only its text. Pure. */
function plainLink(text: string, url: string, appOrigin?: string): string {
  const absolute = url.startsWith('/')
    ? appOrigin
      ? `${appOrigin.replace(/\/+$/, '')}${url}`
      : null
    : url;
  if (!absolute) return text;
  return text === url || text === absolute ? absolute : `${text} (${absolute})`;
}

/**
 * An Oren reply as plain text for a Telegram message: the chat app's markdown
 * (bold, headings, links, :::details fences, code fences) flattened, since the
 * bot sends without parse_mode. Pure.
 */
export function toTelegramText(markdown: string, appOrigin?: string): string {
  return markdown
    .replace(/^[ \t]*(?::::details\b.*|:::|```.*)$/gm, '')
    .replace(LINK, (_, text: string, url: string) =>
      plainLink(text, url, appOrigin),
    )
    .replace(/^#{1,6}[ \t]+/gm, '')
    .replace(/^([ \t]*)[*+][ \t]+/gm, '$1- ')
    .replace(/\*\*|__/g, '')
    .replace(/`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits text into messages Telegram accepts, breaking at a paragraph, then a
 * line, then a space, and only mid-word when a word is longer than a message. Pure.
 */
export function splitTelegramText(
  text: string,
  max = TELEGRAM_MAX_TEXT,
): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    // The widest break that still fills at least half a message.
    const cut = ['\n\n', '\n', ' ']
      .map((gap) => window.lastIndexOf(gap))
      .find((index) => index >= max / 2);
    const at = cut ?? max;
    parts.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}
