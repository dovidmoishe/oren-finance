import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {CHANGELOG_DIR, entrySlug, releaseEntry, releaseVersion} from './changelog-entry.mjs';

/** Changelog entries in the checked-out master. */
function localEntries(root) {
  const dir = join(root, CHANGELOG_DIR);
  return readdirSync(dir).filter(file => file.endsWith('.json')).map(file => JSON.parse(readFileSync(join(dir, file), 'utf8')));
}

/**
 * Opens (or refreshes) a pull request that adds a published release to the
 * changelog. Runs in actions/github-script with a checkout of master at `root`.
 * The commit goes through the contents API, so no token reaches git.
 */
export async function openChangelogPull({github, context, core, tag, root}) {
  const version = releaseVersion(tag);
  if (!version) {
    core.notice(`${tag} is not an app release; the changelog is unchanged.`);
    return null;
  }
  const repo = context.repo;
  const {data: release} = await github.rest.repos.getReleaseByTag({...repo, tag});
  if (release.draft || release.prerelease) {
    core.notice(`${tag} is a draft or prerelease; the changelog is unchanged.`);
    return null;
  }

  const entries = localEntries(root);
  const slug = entrySlug(version);
  if (entries.some(entry => entry.slug === slug || entry.release === version)) {
    core.notice(`Oren ${version} is already in the changelog.`);
    return null;
  }
  const entry = releaseEntry({version, publishedAt: release.published_at, body: release.body, url: release.html_url, entries});
  const path = `${CHANGELOG_DIR}/${slug}.json`;
  const branch = `changelog/${slug}`;

  // Start the branch from master again on every run, so a re-run replaces the last attempt.
  const {data: master} = await github.rest.git.getRef({...repo, ref: 'heads/master'});
  try {
    await github.rest.git.createRef({...repo, ref: `refs/heads/${branch}`, sha: master.object.sha});
  } catch (error) {
    if (error.status !== 422) throw error; // 422: the branch exists from an earlier run.
    await github.rest.git.updateRef({...repo, ref: `heads/${branch}`, sha: master.object.sha, force: true});
  }
  const title = `feat(changelog): publish oren ${version} release notes`;
  await github.rest.repos.createOrUpdateFileContents({
    ...repo, branch, path,
    message: title,
    content: Buffer.from(`${JSON.stringify(entry, null, 2)}\n`).toString('base64'),
  });

  const body = [
    `Adds [Oren ${version}](${release.html_url}) to the changelog at \`/changelog/${slug}\`, from the published release notes.`,
    '',
    'Edit the copy here before merging if it reads like a list of pull requests. Add screenshots or a film to the entry if this release has them. Merging deploys the entry and its share card.',
  ].join('\n');
  const {data: open} = await github.rest.pulls.list({...repo, head: `${repo.owner}:${branch}`, state: 'open'});
  const {data: pull} = open.length
    ? await github.rest.pulls.update({...repo, pull_number: open[0].number, title, body})
    : await github.rest.pulls.create({...repo, head: branch, base: 'master', title, body});
  await core.summary.addHeading(`Oren ${version} changelog entry`).addLink('Open the pull request', pull.html_url).write();
  return {slug, url: pull.html_url};
}
