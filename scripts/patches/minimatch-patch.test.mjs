import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

// GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 are fixed only in minimatch 11, which dropped makeRe/AST;
// patches/minimatch@10.2.6.patch backports the upstream fixes (isaacs/minimatch@77a0f5c and 11.0.8's escape()). Every
// locked 7.x-10.x copy must carry them.
const store = fileURLToPath(new URL('../../node_modules/.pnpm/', import.meta.url));
const lockfile = readFileSync(new URL('../../pnpm-lock.yaml', import.meta.url), 'utf8');
const versions = [...new Set([...lockfile.matchAll(/^ {2}minimatch@(\d[^:(]*):$/gm)].map((match) => match[1]))].filter(
  (version) => ['7', '8', '9', '10'].includes(version.split('.')[0]),
);
const require = createRequire(import.meta.url);
const optimizationLevel = 2;

test('every locked minimatch 7.x-10.x version is installed patched', () => {
  assert.ok(versions.length > 0);
  for (const version of versions) {
    assert.ok(patchedCopy(version), `minimatch@${version} has no patched copy; add it to patchedDependencies`);
  }
});

for (const version of versions) {
  const copy = patchedCopy(version);
  if (!copy) continue;
  const { Minimatch, escape, unescape } = require(join(store, copy, 'node_modules/minimatch'));

  test(`minimatch@${version} stops **/.. splits at braceExpandMax`, () => {
    const pattern = Array(30).fill('**/../a/b').join('/');
    assert.equal(new Minimatch(pattern, { optimizationLevel, braceExpandMax: 64 }).set.length, 64);
  });

  test(`minimatch@${version} still splits and matches below the max`, () => {
    const mm = new Minimatch('**/../a/b/**/../c/d', { optimizationLevel });
    assert.equal(mm.set.length, 4);
    assert.equal(mm.match('../a/b/../c/d'), true);
    assert.equal(mm.match('x/a/b/y/c/d'), true);
    assert.equal(typeof mm.makeRe(), 'object');
  });

  test(`minimatch@${version} escape() output only matches the literal text`, async () => {
    const esm = await import(pathToFileURL(join(store, copy, 'node_modules/minimatch/dist/esm/index.js')).href);
    for (const library of [{ Minimatch, escape, unescape }, esm]) {
      for (const [text, options] of [
        ['!secret.txt', {}],
        ['#notes.md', {}],
        ['!secret.txt', { windowsPathsNoEscape: true }],
        ['#notes.md', { windowsPathsNoEscape: true }],
        ['x\\*', {}],
        ['x{a,b}', { windowsPathsNoEscape: true, magicalBraces: true }],
      ]) {
        const pattern = library.escape(text, options);
        const matcher = new library.Minimatch(pattern, options);
        assert.equal(matcher.match(text), true, `${pattern} must match ${text}`);
        assert.equal(matcher.match('passwd'), false, `${pattern} must not match passwd`);
        assert.equal(matcher.match('xa'), false, `${pattern} must not match xa`);
        assert.equal(library.unescape(pattern, options), text);
      }
      // Braces stay braces without magicalBraces, but expanding them must not turn the escaped `*` into a wildcard.
      const braces = new library.Minimatch(library.escape('x\\*{,}'));
      assert.equal(braces.match('x\\*'), true);
      assert.equal(braces.match('x\\anything'), false);
      // A caller's brace group must not turn the escaped backslash's neighbour into a wildcard.
      const combined = new library.Minimatch(`${library.escape('x\\*')}.{js,ts}`);
      assert.equal(combined.match('x\\*.js'), true);
      assert.equal(combined.match('x\\anything.js'), false);
    }
  });
}

function patchedCopy(version) {
  return readdirSync(store).find((entry) => entry.startsWith(`minimatch@${version}_patch_hash=`));
}
