import {execFileSync} from 'node:child_process';
import {productionDeployments} from './deployments.mjs';
import {fallbackNotes, parseNotes, pullNumbers, releaseName, renderBody} from './notes.mjs';
import {latestVersionTag, nextVersion} from './version.mjs';

// The first release has no previous tag; it covers this many recent pull requests.
const FIRST_RELEASE_PULLS = 60;
const BODY_LIMIT = 1500;
const CHANGELOG = 'apps/web/content/changelog';

export const runGit = args => execFileSync('git', args, {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}).trim();
const lines = text => text ? text.split('\n') : [];

/** Published changelog entries at `ref`, by slug. Empty when the folder did not exist yet. */
function publishedEntries(git, ref) {
  let paths;
  try {
    paths = lines(git(['ls-tree', '--name-only', `${ref}:${CHANGELOG}`]));
  } catch {
    return new Map(); // A release from before the changelog existed published none.
  }
  const entries = new Map();
  for (const path of paths) {
    if (!path.endsWith('.json')) continue;
    const entry = JSON.parse(git(['show', `${ref}:${CHANGELOG}/${path}`]));
    // A release's own entry rolls up earlier ones, so it never feeds the next release.
    if (entry.status === 'published' && !entry.release) entries.set(entry.slug ?? path, entry);
  }
  return entries;
}

/**
 * Entries published at `target` that were not published at `previousTag`.
 * Comparing the two trees, not dates, keeps an entry dated on the release day
 * from repeating and still includes a late entry with an earlier date.
 */
function newChangelogEntries(git, previousTag, target) {
  const before = previousTag ? publishedEntries(git, previousTag) : new Map();
  return [...publishedEntries(git, target)].filter(([slug]) => !before.has(slug))
    .map(([, entry]) => ({date: entry.date, title: entry.title, summary: entry.summary, sections: entry.sections ?? []}))
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function existingRelease(github, repo, tag) {
  for await (const {data} of github.paginate.iterator(github.rest.repos.listReleases, {...repo, per_page: 100})) {
    const match = data.find(release => release.tag_name === tag);
    if (match) return match;
  }
  return null;
}

/**
 * Drafts the next release from what is running in production. The draft is
 * never published here: a person edits the summary and publishes it.
 * `summarize` turns {version, pulls, changelog} into notes; without it, or if
 * it fails, the draft groups pull request titles instead.
 */
export async function cutRelease({github, context, core, bump, summarize = null, git = runGit}) {
  const repo = context.repo;
  // The workflow checks out full history with tags.
  const previousTag = latestVersionTag(lines(git(['tag', '--list', 'v*'])));
  const version = nextVersion(previousTag, bump);
  const tag = `v${version}`;

  const [current] = await productionDeployments({github, repo, limit: 10});
  if (!current) throw Error('No verified production deployment to release');
  const target = current.sha;
  if (previousTag) {
    try {
      git(['merge-base', '--is-ancestor', previousTag, target]);
    } catch {
      throw Error(`Production (${target}) does not contain ${previousTag}`);
    }
  }

  const range = previousTag ? [`${previousTag}..${target}`] : ['-n', String(FIRST_RELEASE_PULLS * 3), target];
  let numbers = pullNumbers(lines(git(['log', '--first-parent', '--reverse', '--format=%s', ...range])));
  if (!previousTag) numbers = numbers.slice(-FIRST_RELEASE_PULLS);
  if (!numbers.length) throw Error(`Nothing merged since ${previousTag}`);

  const pulls = [];
  for (const number of numbers) {
    const {data} = await github.rest.pulls.get({...repo, pull_number: number});
    pulls.push({number, title: data.title, body: (data.body ?? '').slice(0, BODY_LIMIT)});
  }
  const changelog = newChangelogEntries(git, previousTag, target);

  let notes = null;
  if (summarize) {
    try {
      notes = parseNotes(await summarize({version, pulls, changelog}));
    } catch (error) {
      core.warning(`Summary not written (${error.name}: ${error.message}); grouping pull request titles instead.`);
    }
  }
  const body = renderBody({notes: notes ?? fallbackNotes(pulls), pulls, previousTag});

  const existing = await existingRelease(github, repo, tag);
  if (existing && !existing.draft) throw Error(`${tag} is already published`);
  const release = {...repo, tag_name: tag, target_commitish: target, name: releaseName(version), body, draft: true};
  let data;
  try {
    ({data} = existing
      ? await github.rest.repos.updateRelease({...release, release_id: existing.id})
      : await github.rest.repos.createRelease(release));
  } catch (error) {
    // GitHub refuses GITHUB_TOKEN a release at a commit whose workflow files
    // differ from master's, which happens whenever production trails master.
    if (/workflow/i.test(error.message ?? '')) {
      throw Error(`GitHub refused the release at ${target} because its workflow files differ from master. ` +
        'Set the RELEASE_TOKEN secret (contents and workflows write) and run again.', {cause: error});
    }
    throw error;
  }

  await core.summary
    .addHeading(`Draft ${releaseName(version)}`)
    .addRaw(`${pulls.length} pull requests since ${previousTag ?? 'the start'}, released at ${target}. `)
    .addRaw(notes ? 'The summary was drafted by Claude; review it before publishing.' : 'No summary was drafted; write one before publishing.')
    .addLink(' Open the draft', data.html_url)
    .write();
  return {version, target, url: data.html_url, summarized: Boolean(notes)};
}
