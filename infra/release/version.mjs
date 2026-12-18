// Release versions are plain semver tags: v0.1.0, v0.1.1, v0.2.0.
const VERSION_TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export const FIRST_VERSION = '0.1.0';
export const BUMPS = ['patch', 'minor', 'major'];

export function parseVersionTag(tag) {
  const match = VERSION_TAG.exec(tag ?? '');
  return match ? match.slice(1).map(Number) : null;
}

function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** The highest version tag, or null when no release has been cut yet. */
export function latestVersionTag(tags) {
  let latest = null;
  for (const tag of tags) {
    const version = parseVersionTag(tag);
    if (version && (!latest || compare(version, latest.version) > 0)) latest = {tag, version};
  }
  return latest?.tag ?? null;
}

/** The version after `latestTag`. The first release is always FIRST_VERSION. */
export function nextVersion(latestTag, bump) {
  if (!BUMPS.includes(bump)) throw Error(`Unknown version bump: ${bump}`);
  if (latestTag === null) return FIRST_VERSION;
  const version = parseVersionTag(latestTag);
  if (!version) throw Error(`Not a version tag: ${latestTag}`);
  const [major, minor, patch] = version;
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}
