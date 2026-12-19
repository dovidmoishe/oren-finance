/**
 * The one look every Oren email shares, from
 * .agents/skills/brand-graphics/brand.md: the OREN lockup on warm paper, a
 * white card that opens on a painting fading into mist, a two-line headline
 * (statement in ink, payoff in muted grey), quiet content and a plain footer.
 *
 * Layout tables and inline styles keep it intact in email clients. Onest and
 * Geist load where the client allows web fonts and fall back to system sans.
 * No pill badges.
 */

/** Painted headers in app/public/email, cut from the brand paintings. */
export type EmailScene = 'valley' | 'lake' | 'garden';

const C = {
  ground: '#f5f2ed',
  line: '#eae5df',
  ink: '#13100c',
  body: '#474139',
  muted: '#746c62',
  paper: '#fcfaf7',
  link: '#574683',
  up: '#1f7a4d',
  down: '#a3333d',
} as const;

const SANS = `'Onest',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif`;
const NUM = `'Geist',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif`;

/** Green and red only ever mean a price or value went up or down. */
export type Tone = 'up' | 'down';

const toneColor = (tone?: Tone) =>
  tone === 'up' ? C.up : tone === 'down' ? C.down : C.ink;

export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  );
}

/** A paragraph of body copy. `html` must already be escaped. */
export function paragraph(html: string, size: 14 | 16 = 16) {
  return `<p style="margin:16px 0 0;font:400 ${size}px/1.6 ${SANS};color:${C.body}">${html}</p>`;
}

/** Small print under content, such as an agency notice. Escaped here. */
export function fine(text: string) {
  return `<p style="margin:18px 0 0;font:400 12px/1.6 ${SANS};color:${C.muted};overflow-wrap:anywhere">${escapeHtml(text)}</p>`;
}

export function sectionTitle(text: string) {
  return `<p style="margin:34px 0 4px;font:600 12px/1.4 ${SANS};letter-spacing:.08em;text-transform:uppercase;color:${C.muted}">${escapeHtml(text)}</p>`;
}

/** Big figures in a quiet paper panel. Stacks on narrow screens. */
export function stats(
  items: { label: string; value: string; tone?: Tone; note?: string }[],
) {
  if (!items.length) return '';
  const width = Math.floor(100 / items.length);
  return `<table role="presentation" class="stack" width="100%" cellspacing="0" cellpadding="0" style="margin-top:26px;background:${C.paper};border:1px solid ${C.line};border-radius:16px"><tr>${items
    .map(
      ({ label, value, tone, note }, index) =>
        `<td valign="top" width="${width}%" style="padding:18px 20px;${index ? `border-left:1px solid ${C.line};` : ''}"><p style="margin:0 0 8px;font:500 13px/1.3 ${SANS};color:${C.muted}">${escapeHtml(label)}</p><p style="margin:0;font:600 26px/1.15 ${NUM};font-variant-numeric:tabular-nums;letter-spacing:-.02em;word-break:break-word;color:${toneColor(tone)}">${escapeHtml(value)}</p>${note ? `<p style="margin:6px 0 0;font:400 12px/1.4 ${SANS};color:${C.muted}">${escapeHtml(note)}</p>` : ''}</td>`,
    )
    .join('')}</tr></table>`;
}

/** Label and value rows. Values use Geist with tabular figures. */
export function rows(items: { label: string; value: string; tone?: Tone }[]) {
  if (!items.length) return '';
  const last = items.length - 1;
  const cell = (index: number) =>
    `padding:13px 0;${index < last ? `border-bottom:1px solid ${C.line};` : ''}`;
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:8px">${items
    .map(
      ({ label, value, tone }, index) =>
        `<tr><td style="${cell(index)}font:400 14px/1.4 ${SANS};color:${C.muted}">${escapeHtml(label)}</td><td align="right" style="${cell(index)}font:600 14px/1.4 ${NUM};font-variant-numeric:tabular-nums;color:${toneColor(tone)}">${escapeHtml(value)}</td></tr>`,
    )
    .join('')}</table>`;
}

/**
 * Linked headlines with a small context line above, then an optional summary
 * or several summary lines, each its own paragraph.
 */
export function entries(
  items: {
    context?: string;
    title: string;
    href: string;
    summary?: string;
    lines?: string[];
  }[],
) {
  const last = items.length - 1;
  const line = (text: string) =>
    `<p style="margin:6px 0 0;font:400 14px/1.55 ${SANS};color:${C.body};overflow-wrap:anywhere">${escapeHtml(text)}</p>`;
  return items
    .map(
      ({ context, title, href, summary, lines = [] }, index) =>
        `<div style="padding:16px 0;${index < last ? `border-bottom:1px solid ${C.line}` : ''}">${context ? `<p style="margin:0 0 6px;font:500 12px/1.4 ${SANS};color:${C.muted}">${escapeHtml(context)}</p>` : ''}<a href="${escapeHtml(href)}" style="font:600 16px/1.4 ${SANS};color:${C.ink};text-decoration:none;overflow-wrap:anywhere">${escapeHtml(title)}</a>${[summary ?? '', ...lines].filter(Boolean).map(line).join('')}</div>`,
    )
    .join('');
}

/** One black button, optionally followed by a text link. */
export function actions(
  primary: { label: string; href: string },
  secondary?: { label: string; href: string },
) {
  const button = `<a href="${escapeHtml(primary.href)}" style="display:inline-block;background:${C.ink};color:#ffffff;border-radius:10px;padding:14px 20px;font:600 15px/1 ${SANS};text-decoration:none;white-space:nowrap">${escapeHtml(primary.label)}</a>`;
  const link = secondary
    ? `<td style="padding-left:18px;vertical-align:middle"><a href="${escapeHtml(secondary.href)}" style="font:600 15px/1 ${SANS};color:${C.link};text-decoration:underline;white-space:nowrap">${escapeHtml(secondary.label)}</a></td>`
    : '';
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:28px"><tr><td style="vertical-align:middle">${button}</td>${link}</tr></table>`;
}

/** A footer link. */
export function footerLink(label: string, href: string) {
  return `<a href="${escapeHtml(href)}" style="color:${C.muted};text-decoration:underline">${escapeHtml(label)}</a>`;
}

export function emailShell(input: {
  /** Any URL on the web app origin. Images load from its /email folder. */
  origin: string;
  subject: string;
  /** Inbox preview line. */
  preheader: string;
  scene: EmailScene;
  statement: string;
  payoff: string;
  /** Already-escaped HTML built from the helpers above. */
  content: string;
  /** Why the person got this email. Escaped here. */
  reason: string;
  /** Already-escaped footer links. */
  links: string[];
}) {
  const asset = (path: string) => escapeHtml(new URL(path, input.origin).href);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(input.subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600&amp;family=Geist:wght@500;600&amp;display=swap" rel="stylesheet">
<style>@media (max-width:520px){.pad{padding-left:22px!important;padding-right:22px!important}.headline{font-size:28px!important}.stack td{display:block!important;width:auto!important;border-left:0!important}.stack td+td{border-top:1px solid ${C.line}!important}}</style>
</head>
<body style="margin:0;padding:0;background:${C.ground};color:${C.ink};font-family:${SANS};-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.ground}"><tr><td align="center" style="padding:28px 12px 36px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px">
<tr><td style="padding:0 4px 16px"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="padding-right:9px"><img src="${asset('/oren-email-mark.png')}" alt="" width="28" height="28" style="display:block;border:0"></td><td style="font:600 14px/1 ${SANS};letter-spacing:.16em;color:${C.ink}">OREN</td></tr></table></td></tr>
<tr><td style="background:#ffffff;border:1px solid ${C.line};border-radius:24px">
<img src="${asset(`/email/${input.scene}.jpg`)}" alt="" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:23px 23px 0 0">
<div class="pad" style="padding:4px 36px 36px">
<h1 class="headline" style="margin:0;font:500 34px/1.12 ${SANS};letter-spacing:-.045em;color:${C.ink}">${escapeHtml(input.statement)}<br><span style="color:${C.muted}">${escapeHtml(input.payoff)}</span></h1>
${input.content}
</div>
</td></tr>
<tr><td style="padding:22px 8px 0;font:400 12px/1.7 ${SANS};color:${C.muted}">${escapeHtml(input.reason)}<br>${input.links.join(' &nbsp;·&nbsp; ')}<br>Oren · oren.finance</td></tr>
</table></td></tr></table></body></html>`;
}
