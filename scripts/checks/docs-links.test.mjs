import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { docsPagesIn, findBrokenDocsLinks } from './docs-links.mjs';

test('every docs link of the web app and the plugin pages opens an existing page', () => {
  const { links, broken } = findBrokenDocsLinks(resolve(import.meta.dirname, '../..'));
  assert.deepEqual(broken, []);
  assert.ok(links > 10, `expected to find the known links, found ${links}`);
});

test('reads written-out links and helper calls', () => {
  const pages = (source) => docsPagesIn(source).map(({ page }) => page);
  assert.deepEqual(pages(`"docsUrl": "https://docs.attraccess.com/#/de/developer/mcp#top"`), ['de/developer/mcp']);
  assert.deepEqual(pages(`publicDocsUrl('plugins/overview', language)`), [
    'en/plugins/overview',
    'de/plugins/overview',
  ]);
  assert.deepEqual(pages(`new URL('/docs/user/sso-providers', base)`), [null]);
  assert.deepEqual(pages(`'https://docs.attraccess.com/#/plugins/overview'`), [null]);
  assert.deepEqual(pages(`installedDocsPath(page, language)`), [null, null]);
  assert.deepEqual(pages('`https://docs.attraccess.com/#/${language}/plugins/overview`'), [null]);
  assert.deepEqual(pages('`https://docs.attraccess.com/#/en/${page}`'), [null]);
  assert.deepEqual(pages(`path: getBaseUrl() + '/docs',`), []);
});

test('reports a page that is missing in one language', () => {
  const root = mkdtempSync(join(tmpdir(), 'docs-links-'));
  try {
    const files = {
      'docs/en/a.md': '# A',
      'docs/de/b.md': '# B',
      'apps/frontend/src/x.ts': `installedDocsPath('a', language)`,
      'apps/frontend/src/de.json': `{"url":"https://docs.attraccess.com/#/en/a"}`,
      'apps/frontend/src/x.test.ts': `installedDocsPath('missing', language)`,
    };
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
    assert.deepEqual(findBrokenDocsLinks(root).broken, [
      'apps/frontend/src/de.json: https://docs.attraccess.com/#/en/a is not de',
      'apps/frontend/src/x.ts: docs/de/a.md does not exist',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
