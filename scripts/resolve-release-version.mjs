import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/**
 * Parse a version string (with or without leading `v`).
 * Returns null if invalid.
 */
export function parseSemver(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/, '');
  const match = SEMVER_RE.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
    version: cleaned,
  };
}

/**
 * Compare two parsed semver objects (stable > prerelease for same major.minor.patch).
 */
export function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return a.prerelease.localeCompare(b.prerelease);
}

/**
 * Find the highest `vX.Y.Z` tag from a list of git tags.
 */
export function findLatestVersionTag(tags) {
  let best = null;
  for (const tag of tags) {
    if (typeof tag !== 'string' || !tag.startsWith('v')) continue;
    const parsed = parseSemver(tag);
    if (!parsed || parsed.prerelease) continue;
    if (!best || compareSemver(parsed, best) > 0) best = parsed;
  }
  return best;
}

/**
 * Resolve release version and tag for GitHub Actions (`push` tag or `workflow_dispatch`).
 */
export function resolveReleaseVersion({
  eventName,
  refName = '',
  bump = 'patch',
  customVersion = '',
  existingTags = [],
  fallbackVersion = '0.0.0',
}) {
  const tagSet = new Set(existingTags.map((t) => t.trim()).filter(Boolean));

  if (eventName === 'push') {
    if (!refName.startsWith('v')) {
      throw new Error(`Push trigger ref must start with 'v', got: ${refName}`);
    }
    const parsed = parseSemver(refName);
    if (!parsed) {
      throw new Error(`Invalid release tag semver: ${refName}`);
    }
    return {
      version: parsed.version,
      tag: `v${parsed.version}`,
      prerelease: parsed.prerelease !== null,
      createTag: false,
    };
  }

  if (eventName === 'workflow_dispatch') {
    let targetVersion;
    if (bump === 'custom') {
      const parsed = parseSemver(customVersion);
      if (!parsed) {
        throw new Error(`Invalid custom version: "${customVersion}". Expected X.Y.Z (e.g. 1.9.0).`);
      }
      targetVersion = parsed.version;
    } else if (bump === 'patch' || bump === 'minor' || bump === 'major') {
      const latest = findLatestVersionTag(existingTags) ?? parseSemver(fallbackVersion);
      if (!latest) {
        throw new Error(`Cannot determine base version from tags or fallback (${fallbackVersion})`);
      }
      if (bump === 'major') targetVersion = `${latest.major + 1}.0.0`;
      else if (bump === 'minor') targetVersion = `${latest.major}.${latest.minor + 1}.0`;
      else targetVersion = `${latest.major}.${latest.minor}.${latest.patch + 1}`;
    } else {
      throw new Error(`Unsupported bump mode: ${bump}`);
    }

    const parsed = parseSemver(targetVersion);
    const tag = `v${parsed.version}`;
    if (tagSet.has(tag)) {
      throw new Error(`Release tag ${tag} already exists.`);
    }
    return {
      version: parsed.version,
      tag,
      prerelease: parsed.prerelease !== null,
      createTag: true,
    };
  }

  throw new Error(`Unsupported GitHub event: ${eventName}`);
}

function listGitTags() {
  try {
    const out = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' });
    return out.split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = resolveReleaseVersion({
    eventName: process.env.GITHUB_EVENT_NAME || '',
    refName: process.env.GITHUB_REF_NAME || '',
    bump: process.env.RELEASE_BUMP || 'patch',
    customVersion: process.env.RELEASE_CUSTOM_VERSION || '',
    existingTags: listGitTags(),
    fallbackVersion: process.env.PACKAGE_VERSION || '0.0.0',
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
