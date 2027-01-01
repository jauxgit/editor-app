import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findLatestVersionTag,
  parseSemver,
  resolveReleaseVersion,
} from '../scripts/resolve-release-version.mjs';

test('parseSemver validates stable and prerelease versions', () => {
  assert.deepEqual(parseSemver('v1.8.0'), {
    major: 1,
    minor: 8,
    patch: 0,
    prerelease: null,
    version: '1.8.0',
  });
  assert.deepEqual(parseSemver('2.0.0-beta.1'), {
    major: 2,
    minor: 0,
    patch: 0,
    prerelease: 'beta.1',
    version: '2.0.0-beta.1',
  });
  assert.equal(parseSemver('1.8'), null);
  assert.equal(parseSemver('1.8.0; rm -rf /'), null);
  assert.equal(parseSemver(''), null);
});

test('findLatestVersionTag picks highest stable vX.Y.Z tag and ignores prereleases', () => {
  const latest = findLatestVersionTag(['v1.7.0', 'v1.10.0', 'v1.8.0', 'v2.0.0-alpha.1', 'notes']);
  assert.equal(latest?.version, '1.10.0');
});

test('resolveReleaseVersion handles push tag trigger', () => {
  assert.deepEqual(
    resolveReleaseVersion({
      eventName: 'push',
      refName: 'v1.9.0',
      existingTags: ['v1.8.0', 'v1.9.0'],
    }),
    { version: '1.9.0', tag: 'v1.9.0', prerelease: false, createTag: false },
  );
  assert.deepEqual(
    resolveReleaseVersion({
      eventName: 'push',
      refName: 'v2.0.0-rc.1',
    }),
    { version: '2.0.0-rc.1', tag: 'v2.0.0-rc.1', prerelease: true, createTag: false },
  );
  assert.throws(
    () => resolveReleaseVersion({ eventName: 'push', refName: 'v1.9' }),
    /Invalid release tag semver/,
  );
});

test('resolveReleaseVersion bumps patch/minor/major and validates custom versions on dispatch', () => {
  const tags = ['v1.7.0', 'v1.8.0'];
  assert.deepEqual(
    resolveReleaseVersion({ eventName: 'workflow_dispatch', bump: 'patch', existingTags: tags }),
    { version: '1.8.1', tag: 'v1.8.1', prerelease: false, createTag: true },
  );
  assert.deepEqual(
    resolveReleaseVersion({ eventName: 'workflow_dispatch', bump: 'minor', existingTags: tags }),
    { version: '1.9.0', tag: 'v1.9.0', prerelease: false, createTag: true },
  );
  assert.deepEqual(
    resolveReleaseVersion({ eventName: 'workflow_dispatch', bump: 'major', existingTags: tags }),
    { version: '2.0.0', tag: 'v2.0.0', prerelease: false, createTag: true },
  );
  assert.deepEqual(
    resolveReleaseVersion({
      eventName: 'workflow_dispatch',
      bump: 'custom',
      customVersion: 'v1.9.0-beta.2',
      existingTags: tags,
    }),
    { version: '1.9.0-beta.2', tag: 'v1.9.0-beta.2', prerelease: true, createTag: true },
  );
  assert.throws(
    () =>
      resolveReleaseVersion({
        eventName: 'workflow_dispatch',
        bump: 'custom',
        customVersion: '1.8.0',
        existingTags: tags,
      }),
    /already exists/,
  );
  assert.throws(
    () =>
      resolveReleaseVersion({
        eventName: 'workflow_dispatch',
        bump: 'custom',
        customVersion: '$(evil)',
        existingTags: tags,
      }),
    /Invalid custom version/,
  );
});
