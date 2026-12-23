import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// pnpm-workspace.yaml forces domutils 4 on every dependency. 4 stopped re-exporting domhandler's node checks, which
// css-select calls on domutils (MJML's inline CSS failed with "adapter.isTag is not a function");
// patches/domutils@*.patch restores them.
const store = fileURLToPath(new URL('../../node_modules/.pnpm/', import.meta.url));
const require = createRequire(import.meta.url);
const lockfile = readFileSync(new URL('../../pnpm-lock.yaml', import.meta.url), 'utf8');
const locked = (name) => [
  ...new Set([...lockfile.matchAll(new RegExp(`^ {2}${name}@(\\d[^:(]*):$`, 'gm'))].map((match) => match[1])),
];
// The store can keep copies an earlier install left behind, so only the patched copy of a locked domutils counts.
const installedCopy = (name, version, mark = '') =>
  readdirSync(store).find((directory) => directory.startsWith(`${name}@${version}`) && directory.includes(mark));

test('every locked domutils keeps the node checks of domutils 3', () => {
  const versions = locked('domutils');
  assert.ok(versions.length > 0);
  for (const version of versions) {
    const copy = installedCopy('domutils', version, 'patch_hash=');
    assert.ok(copy, `domutils@${version} has no patched copy; add it to patchedDependencies`);
    const domutils = require(join(store, copy, 'node_modules/domutils/dist/index.js'));
    for (const name of ['isTag', 'isCDATA', 'isText', 'isComment', 'isDocument', 'hasChildren']) {
      assert.equal(typeof domutils[name], 'function', `${copy} does not export ${name}`);
    }
  }
});

test('css-select, as MJML inline CSS uses it, matches with domutils 4', () => {
  for (const version of locked('css-select')) {
    const { selectAll } = require(join(store, installedCopy('css-select', version), 'node_modules/css-select'));
    const child = { type: 'tag', name: 'div', attribs: {}, children: [] };
    const parent = { type: 'tag', name: 'div', attribs: { class: 'a' }, children: [child], parent: null };
    child.parent = parent;
    assert.deepEqual(selectAll('.a div', [parent]), [child]);
  }
});
