import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { cachedFiles, currentVersion, expectedVersion } from '../scripts/stamp.mjs';

test('the service worker caches every source file and icon', () => {
  const cached = cachedFiles();
  for (const dir of ['src', 'icons']) {
    for (const file of readdirSync(new URL(`../${dir}`, import.meta.url))) assert.ok(cached.includes(`${dir}/${file}`), file);
  }
});

test('the service worker version matches the files; run `npm run stamp` if this fails', () => {
  assert.equal(currentVersion(), expectedVersion());
});
