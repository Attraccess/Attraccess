import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { headingIds, proseLines } from '../lib/docs-markdown.mjs';
import { pairPages } from './build-docs-site.mjs';

// Checks internal links in docs/<lang>/ the way the docs site (docsify 4.13.1, hash routing, relativePath off)
// resolves them, and that the English and German docs have the same pages. Not handled, because the docs do not use
// them: setext headings, headings inside blockquotes or lists, reference-style links, raw <a href> links, links split
// across lines and percent-encoded anchors.

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');
const LANGUAGES = ['en', 'de'];

function markdownFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

const anchorCache = new Map();
function anchorsOf(file) {
  if (!anchorCache.has(file)) anchorCache.set(file, new Set(headingIds(fs.readFileSync(file, 'utf8'))));
  return anchorCache.get(file);
}

/**
 * Internal links of a line, with inline code removed: { image, target }, plus raw: true for ':ignore' links, which
 * docsify leaves to the browser. Web links and ':include' embeds are skipped.
 */
function internalLinks(line) {
  const links = [];
  const pattern = /(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+("[^"]*"|'[^']*'))?\)/g;
  for (const [, bang, target, title = ''] of line.replace(/`[^`]*`/g, '').matchAll(pattern)) {
    if (/^(https?:|mailto:|#\/)/.test(target) || /:include\b/.test(title)) continue;
    links.push({ image: bang === '!', target, ...(/:ignore\b/.test(title) && { raw: true }) });
  }
  return links;
}

function linkProblem(file, languageRoot, { image, target, raw }) {
  const [pathPart, anchor] = target.split('#');
  if (raw) {
    // The browser resolves it from the folder of index.html: docs/ under the API's /docs/. The
    // build of docs.attraccess.com makes it root-relative (rootPageLinks).
    if (/^[./]/.test(pathPart)) return `${target} (':ignore' link; write it from the docs folder, e.g. _media/x.pdf)`;
    return fs.existsSync(path.join(DOCS, pathPart)) ? null : `${target} (missing file)`;
  }
  if (image) {
    // Images are resolved from the page's folder.
    return fs.existsSync(path.resolve(path.dirname(file), pathPart)) ? null : `${target} (missing image)`;
  }
  if (pathPart.startsWith('.')) {
    // relativePath is off: "../x.md" becomes "#/../x", which leaves the language root.
    return `${target} (relative page link; write it from the language root, e.g. plugins/x.md)`;
  }
  const page = pathPart === '' ? file : path.join(languageRoot, pathPart.replace(/^\//, ''));
  if (!fs.existsSync(page)) return `${target} (missing file)`;
  if (anchor && page.endsWith('.md') && !anchorsOf(page).has(anchor)) {
    return `${target} (no heading with that docsify id)`;
  }
  return null;
}

test('every internal docs link points at an existing page and heading', () => {
  const problems = [];
  for (const language of LANGUAGES) {
    const languageRoot = path.join(DOCS, language);
    for (const file of markdownFiles(languageRoot)) {
      for (const { line, number } of proseLines(fs.readFileSync(file, 'utf8'))) {
        for (const link of internalLinks(line)) {
          const problem = linkProblem(file, languageRoot, link);
          if (problem) problems.push(`${path.relative(DOCS, file)}:${number} ${problem}`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('heading ids follow docsify slug rules', () => {
  const ids = headingIds(
    [
      '# 4. Replace a controller',
      '## Betrieb mit einer Instanz',
      '## E/A-Pfade und `Host`-Zugriff',
      '## Änderungen & Tests',
      "## Operator's **view**",
      '## Setup',
      '## Setup',
      '```md',
      '## Not a heading',
      '~~~',
      '## Still not a heading',
      '```',
      '## Custom :id=my-anchor',
      '## Ignored {docsify-ignore}',
      '## http_requests_total and _emphasis_',
      '## A &amp; B',
      '```js title',
      '## Inside a fence with an info string',
      '```',
    ].join('\n'),
  );
  assert.deepEqual(ids, [
    '_4-replace-a-controller',
    'betrieb-mit-einer-instanz',
    'ea-pfade-und-host-zugriff',
    'Änderungen-amp-tests',
    'operator39s-view',
    'setup',
    'setup-1',
    'my-anchor',
    'ignored',
    'http_requests_total-and-emphasis',
    'a-amp-b',
  ]);
});

test('relative page links are rejected, relative images are resolved from the page folder', () => {
  const file = path.join(DOCS, 'en', 'attractap', 'using-the-reader.md');
  const root = path.join(DOCS, 'en');
  assert.match(linkProblem(file, root, { image: false, target: '../settings/security.md' }), /relative page link/);
  assert.equal(linkProblem(file, root, { image: false, target: 'settings/security.md' }), null);
  assert.match(linkProblem(file, root, { image: true, target: '../missing.png' }), /missing image/);
});

test('links with a single-quoted title are checked, :ignore links are marked raw, :include embeds skipped', () => {
  assert.deepEqual(internalLinks("[a](x.md#c 'title') and [b](y.pdf ':ignore') and [c](z.md ':include')"), [
    { image: false, target: 'x.md#c' },
    { image: false, target: 'y.pdf', raw: true },
  ]);
});

test(':ignore links are resolved from the docs folder', () => {
  const file = path.join(DOCS, 'en', 'home.md');
  const root = path.join(DOCS, 'en');
  assert.equal(linkProblem(file, root, { image: false, target: '_media/logo.png', raw: true }), null);
  assert.match(
    linkProblem(file, root, { image: false, target: '../_media/logo.png', raw: true }),
    /from the docs folder/,
  );
  assert.match(linkProblem(file, root, { image: false, target: '_media/missing.pdf', raw: true }), /missing file/);
});

/** Sidebar entries in order with their depth: page links, and "section" for a heading (its title is translated). */
function sidebarOutline(language, pageName = (page) => page) {
  return fs
    .readFileSync(path.join(DOCS, language, '_sidebar.md'), 'utf8')
    .split('\n')
    .flatMap((line) => {
      const depth = line.match(/^(\s*)- /)?.[1].length;
      if (depth === undefined) return [];
      const page = line.match(/\]\(([^)\s]+)\.md/)?.[1];
      return [`${depth} ${page ? pageName(page) : 'section'}`];
    });
}

test('the German docs have the same pages and sidebar as the English docs', () => {
  const pages = (language) =>
    markdownFiles(path.join(DOCS, language)).map((file) =>
      path.relative(path.join(DOCS, language), file).slice(0, -'.md'.length),
    );
  // The MQTT pages are in different folders; the docs site pairs them for its language switch.
  const pairs = pairPages(pages('en'), pages('de'));
  assert.deepEqual(Object.values(pairs).sort(), pages('de').sort());
  assert.deepEqual(
    sidebarOutline('de'),
    sidebarOutline('en', (page) => pairs[page]),
  );
});
