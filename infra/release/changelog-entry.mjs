// Turns a published release into a changelog entry. Pure: no network, git or files.
import {HEADINGS} from './notes.mjs';

export const CHANGELOG_DIR = 'apps/web/content/changelog';

const VERSION_TAG = /^v(\d+\.\d+\.\d+)$/;

/** The version a release tag names, or null for tags that are not app releases (android-1). */
export function releaseVersion(tag) {
  return VERSION_TAG.exec(tag ?? '')?.[1] ?? null;
}

export const entrySlug = version => `oren-${version.replaceAll('.', '-')}`;

/** The calendar day in Lagos, where Oren dates its changelog. */
export function lagosDate(iso) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(iso));
}

/**
 * Reads the notes a person published: `## headline`, the summary, then
 * `### Added|Improved|Fixed` lists. Everything from `<details>` on (the pull
 * request list) stays on GitHub.
 */
export function parseReleaseBody(body) {
  const text = (body ?? '').replace(/\r\n/g, '\n').split(/^<details>/m)[0];
  let headline = null;
  const summary = [];
  const sections = [];
  let section = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^#{2,3}\s+(.+)$/.exec(line);
    if (heading) {
      const name = heading[1].trim();
      if (HEADINGS.includes(name)) {
        if (sections.some(existing => existing.heading === name)) throw Error(`The release repeats the ${name} heading`);
        section = {heading: name, items: []};
        sections.push(section);
      } else if (!headline && !section && line.startsWith('## ')) {
        headline = name;
      } else {
        throw Error(`Unexpected heading in the release notes: ${name}`);
      }
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (item && section) section.items.push(item[1].trim());
    else if (!section) summary.push(line);
    else throw Error(`Text outside a list under ${section.heading}: ${line}`);
  }
  if (!headline) throw Error('The release notes need a "## headline" line');
  if (!summary.length) throw Error('The release notes need a summary under the headline');
  const filled = sections.filter(entry => entry.items.length)
    .sort((a, b) => HEADINGS.indexOf(a.heading) - HEADINGS.indexOf(b.heading));
  return {headline, summary: summary.join(' '), sections: filled};
}

/** Next sequence for `date`, so the release sits above entries already published that day. */
export function nextSequence(entries, date) {
  const sameDay = entries.filter(entry => entry.date === date).map(entry => entry.sequence ?? 0);
  return sameDay.length ? Math.max(...sameDay) + 1 : 0;
}

/**
 * The changelog entry for one release, ready to write as JSON. It never links
 * the GitHub release: the site treats the source repository as private.
 */
export function releaseEntry({version, publishedAt, body, entries}) {
  const notes = parseReleaseBody(body);
  const date = lagosDate(publishedAt);
  const entry = {
    slug: entrySlug(version),
    date,
    sequence: nextSequence(entries, date),
    release: version,
    status: 'published',
    title: notes.headline,
    summary: notes.summary,
  };
  if (notes.sections.length) entry.sections = notes.sections;
  return entry;
}
