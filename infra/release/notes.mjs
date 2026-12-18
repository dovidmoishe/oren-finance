// Pure helpers for release notes. No network or git here, so tests need no mocks.

export const HEADINGS = ['Added', 'Improved', 'Fixed'];

// Pull request types users can notice. refactor, chore, docs, test, build and
// ci changes stay out of release notes.
const HEADING_BY_TYPE = {feat: 'Added', perf: 'Improved', style: 'Improved', fix: 'Fixed'};
const TITLE = /^(\w+)(?:\(([^)]+)\))?!?:\s*(.+)$/;

/** Pull request numbers from first-parent commit subjects, oldest first, each once. */
export function pullNumbers(subjects) {
  const numbers = [];
  for (const subject of subjects) {
    const match = /^Merge pull request #(\d+)\b/.exec(subject) ?? /\(#(\d+)\)$/.exec(subject);
    const number = match && Number(match[1]);
    if (number && !numbers.includes(number)) numbers.push(number);
  }
  return numbers;
}

export function parseTitle(title) {
  const match = TITLE.exec(title ?? '');
  return match ? {type: match[1].toLowerCase(), scope: match[2] ?? null, message: match[3].trim()} : null;
}

export function userFacing(pulls) {
  return pulls.filter(pull => parseTitle(pull.title)?.type in HEADING_BY_TYPE);
}

const sentence = text => text.charAt(0).toUpperCase() + text.slice(1);

/** Notes built from pull request titles alone, used when no summary was written. */
export function fallbackNotes(pulls) {
  const sections = HEADINGS.map(heading => ({heading, items: []}));
  for (const pull of userFacing(pulls)) {
    const {type, message} = parseTitle(pull.title);
    sections.find(section => section.heading === HEADING_BY_TYPE[type]).items.push(sentence(message));
  }
  return {headline: null, summary: null, sections: sections.filter(section => section.items.length)};
}

export const NOTES_SCHEMA = {
  type: 'object',
  properties: {
    headline: {type: 'string', description: 'A short line naming what this release is about, under 80 characters.'},
    summary: {type: 'string', description: 'Two or three plain sentences on what users can now do.'},
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          heading: {type: 'string', enum: HEADINGS},
          items: {type: 'array', items: {type: 'string'}},
        },
        required: ['heading', 'items'],
        additionalProperties: false,
      },
    },
  },
  required: ['headline', 'summary', 'sections'],
  additionalProperties: false,
};

/** Checks a model's notes before they reach a draft. Throws on anything off-shape. */
export function parseNotes(value) {
  const text = item => typeof item === 'string' && item.trim().length > 0;
  if (!value || typeof value !== 'object') throw Error('Release notes are not an object');
  if (!text(value.headline) || value.headline.length > 80) throw Error('Release notes need a headline under 80 characters');
  if (!text(value.summary)) throw Error('Release notes need a summary');
  if (!Array.isArray(value.sections)) throw Error('Release notes need sections');
  const seen = new Set();
  const sections = [];
  for (const section of value.sections) {
    if (!HEADINGS.includes(section?.heading) || seen.has(section.heading)) throw Error(`Unexpected section: ${section?.heading}`);
    seen.add(section.heading);
    if (!Array.isArray(section.items) || !section.items.every(text)) throw Error(`Section ${section.heading} has an empty item`);
    if (section.items.length) sections.push({heading: section.heading, items: section.items.map(item => item.trim())});
  }
  sections.sort((a, b) => HEADINGS.indexOf(a.heading) - HEADINGS.indexOf(b.heading));
  return {headline: value.headline.trim(), summary: value.summary.trim(), sections};
}

export const releaseName = version => `Oren ${version}`;

/** The release body: summary and grouped notes, then every merged pull request. */
export function renderBody({notes, pulls, previousTag}) {
  const lines = [];
  if (notes.headline) lines.push(`## ${notes.headline}`, '');
  if (notes.summary) lines.push(notes.summary, '');
  for (const section of notes.sections) {
    lines.push(`### ${section.heading}`, '', ...section.items.map(item => `- ${item}`), '');
  }
  if (!notes.sections.length) lines.push('No user-facing changes in this release.', '');
  lines.push('<details>', `<summary>All changes${previousTag ? ` since ${previousTag}` : ''}</summary>`, '');
  lines.push(...pulls.map(pull => `- ${pull.title} (#${pull.number})`), '', '</details>');
  return lines.join('\n');
}
