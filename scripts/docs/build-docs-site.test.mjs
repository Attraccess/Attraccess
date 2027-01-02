import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildDocsSite, fillTemplate, pairPages, rootPageLinks } from './build-docs-site.mjs';
import { createHeadingIds, parseHeading } from '../lib/docs-markdown.mjs';
import { renderMarkdown, staticHref } from '../lib/docs-site-markdown.mjs';
import { forwardOldLinks } from '../lib/docs-site-pages.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
let outDir;
let entries;
const read = (file) => fs.readFileSync(path.join(outDir, file), 'utf8');

before(() => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-site-'));
  entries = buildDocsSite({ root, outDir });
});
after(() => fs.rmSync(outDir, { recursive: true, force: true }));

/** The file GitHub Pages serves for a URL, or null. */
function served(url) {
  const name = decodeURIComponent(url.split(/[?#]/)[0]);
  const candidates = name.endsWith('/') ? [`${name}index.html`] : [name, `${name}.html`];
  return candidates.find((file) => fs.statSync(path.join(outDir, file), { throwIfNoEntry: false })?.isFile()) ?? null;
}

const alternatesIn = (text) =>
  [...text.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map(([, code, href]) => [code, href]);

test('every listed page has its own URL, one H1, a description and a canonical URL', () => {
  const titles = new Map();
  for (const { url } of entries) {
    const html = read(served(url));
    assert.equal(html.match(/<h1\b/g)?.length, 1, `${url}: H1`);
    assert.match(html, /<meta name="description" content="[^"]{20,}"/, url);
    assert.ok(html.includes(`<link rel="canonical" href="https://docs.attraccess.com${url}" />`), `${url}: canonical`);
    assert.ok(html.includes(`<html lang="${url.slice(1, 3)}"`), `${url}: language`);
    for (const [, file] of html.matchAll(/rel="preload" as="fetch" crossorigin href="([^"]+)"/g))
      assert.equal(served(file), file, `${url}: preload`);
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    assert.equal(titles.get(title), undefined, `${url} and ${titles.get(title)} share the title "${title}"`);
    titles.set(title, url);
  }
});

test('language alternates are reciprocal', () => {
  const byUrl = new Map(entries.map((entry) => [entry.url, entry]));
  for (const { url, alternates } of entries) {
    for (const code of Object.keys(alternates))
      assert.deepEqual(byUrl.get(alternates[code])?.alternates, alternates, url);
  }
  assert.equal(byUrl.get('/de/mqtt/overview').alternates.en, '/en/devices/mqtt/overview');
});

test('a page without a counterpart has no language alternates', () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-copy-'));
  try {
    const pictures = path.join(root, 'docs/_media');
    fs.cpSync(path.join(root, 'docs'), path.join(copy, 'docs'), {
      recursive: true,
      filter: (file) => !file.startsWith(pictures),
    });
    fs.mkdirSync(path.join(copy, 'docs/_media'));
    fs.rmSync(path.join(copy, 'docs/de/attractap/led-guide.md'));
    const built = buildDocsSite({ root: copy });
    assert.deepEqual(built.find(({ url }) => url === '/en/attractap/led-guide').alternates, {});
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
});

test('every page has all headings and paragraphs of its markdown in the HTML, and the sidebar', () => {
  const words = (text) => text.replace(/&[#\w]+;/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  for (const { url } of entries) {
    const html = read(served(url));
    const article = words(
      html
        .match(/<article[\s\S]*<\/article>/)[0]
        .split(/<[^>]+>/)
        .join(''),
    );
    const source = read(url.endsWith('/') ? `${url}home.md` : `${url}.md`);
    const lines = source.split('\n').filter((line) => /^(#|[\p{L}])/u.test(line) && !/[[\]<>&`:]/.test(line));
    assert.ok(lines.length > 0, url);
    for (const line of lines) assert.ok(article.includes(words(line)), `${url}: ${line}`);
    assert.ok(html.match(/<aside[\s\S]*<\/aside>/)[0].match(/<a /g).length > 20, `${url}: sidebar`);
    assert.doesNotMatch(html, /noindex/, url);
  }
});

test('the sitemap lists exactly the pages of the sidebars, and pages and sitemap name the same alternates', () => {
  const sitemap = new Map(
    [...read('sitemap.xml').matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, entry]) => [
      entry.match(/<loc>https:\/\/[^/]+([^<]+)/)[1],
      alternatesIn(entry),
    ]),
  );
  const sidebar = ['en', 'de'].flatMap((language) =>
    [...read(`${language}/_sidebar.md`).matchAll(/\]\((\/[^)#\s]+)/g)].map(([, href]) => href.replace(/\.md$/, '')),
  );
  assert.deepEqual([...sitemap.keys()].sort(), [...new Set(sidebar)].sort());
  for (const { url, alternates } of entries) {
    const expected = Object.entries(alternates).map(([code, href]) => [code, `https://docs.attraccess.com${href}`]);
    if (expected.length) assert.equal(alternates[url.slice(1, 3)], url);
    assert.deepEqual(alternatesIn(read(served(url))), expected, url);
    assert.deepEqual(sitemap.get(url), expected, `sitemap: ${url}`);
  }
});

test('every internal link and picture in the static pages exists, anchors included', () => {
  const problems = [];
  for (const { url } of entries) {
    const html = read(served(url)).replace(/<(pre|code)\b[\s\S]*?<\/\1>/g, '');
    for (const [, target] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const file = target.startsWith('#') ? served(url) : target.startsWith('/') && served(target);
      const anchor = target.split('#')[1];
      if (!file || (anchor && !read(file).includes(`id="${anchor}"`))) problems.push(`${url}: ${target}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('the sidebar Docsify loads only links to addresses the server has', () => {
  for (const language of ['en', 'de']) {
    const links = [...read(`${language}/_sidebar.md`).matchAll(/\]\((\/[^)\s]+)/g)].map(([, href]) => href);
    assert.equal(links[0], `/${language}/`);
    assert.deepEqual(
      links.filter((href) => !served(href.replace(/\.md$/, ''))),
      [],
    );
  }
});

test('sitemap, robots.txt, llms.txt, CNAME and 404 page are published', () => {
  const sitemap = read('sitemap.xml');
  for (const { url } of entries) assert.ok(sitemap.includes(`<loc>https://docs.attraccess.com${url}</loc>`), url);
  assert.match(read('robots.txt'), /Sitemap: https:\/\/docs\.attraccess\.com\/sitemap\.xml/);
  assert.doesNotMatch(read('robots.txt'), /Disallow:[ \t]*\S/);
  assert.match(read('404.html'), /noindex/);
  assert.equal(read('CNAME'), fs.readFileSync(path.join(root, 'docs/CNAME'), 'utf8'));
  for (const [, file] of read('llms.txt').matchAll(/\(https:\/\/docs\.attraccess\.com(\/[^)]+\.md)\)/g))
    assert.ok(served(file), file);
});

test('a removed page forwards to its replacement and is not in the sitemap', () => {
  for (const language of ['en', 'de']) {
    const removed = `/${language}/devices/self-defined-devices`;
    const target = `/${language}/devices/overview`;
    const html = read(served(removed));
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0; url=${target}" />`), removed);
    assert.ok(html.includes(`<link rel="canonical" href="https://docs.attraccess.com${target}" />`), removed);
    assert.ok(html.includes(`<html lang="${language}">`), removed);
    assert.doesNotMatch(html, /noindex/, removed);
    assert.ok(served(target), target);
    assert.ok(!read('sitemap.xml').includes(removed), removed);
  }
});

test('old "#/" links and the bare domain open the right page', () => {
  const window = {};
  new Function('window', read('assets/site-pages.js'))(window);
  assert.match(read('index.html'), /assets\/site-pages\.js[\s\S]*assets\/old-links\.js/);
  // Also the published file: the function could use module variables the browser doesn't have. It is built in a process
  // without NODE_OPTIONS, because the coverage hook of `nx test` adds such variables itself.
  const build = path.join(outDir, 'published');
  execFileSync(process.execPath, [path.join(root, 'scripts/docs/build-docs-site.mjs'), build], {
    env: { ...process.env, NODE_OPTIONS: '' },
  });
  const published = new Function('window', read('published/assets/old-links.js'));
  const open = (hash, { stored = null, language = 'en-US', blocked = false } = {}) => {
    const targets = [forwardOldLinks, published].map((forward) => {
      let target;
      forward({
        ...window,
        localStorage: {
          getItem: () => {
            if (blocked) throw new Error('blocked');
            return stored;
          },
        },
        navigator: { language },
        location: { hash, replace: (url) => (target = url) },
      });
      return target;
    });
    const [target] = targets;
    assert.equal(targets[1], target, `${hash} in the published file`);
    assert.ok(served(target), `${hash} -> ${target}`);
    return target;
  };
  assert.equal(open('#/de/getting-started/quick-start'), '/de/getting-started/quick-start');
  assert.equal(open('#/en/installation/updating?id=x'), '/en/installation/updating?id=x');
  assert.equal(open('#/plugins/developing-plugins', { stored: 'de' }), '/de/plugins/developing-plugins');
  assert.equal(open('#/mqtt/overview', { language: 'en-GB' }), '/en/devices/mqtt/overview');
  assert.equal(open('#/de/devices/mqtt/overview'), '/de/mqtt/overview');
  assert.equal(open('#/en'), '/en/');
  assert.equal(open('#/en/home.md'), '/en/');
  assert.equal(open('#/?id=features', { stored: 'en' }), '/en/?id=features');
  assert.equal(open('', { language: 'de-AT' }), '/de/');
  assert.equal(open('', { language: 'de-AT', stored: 'en' }), '/en/');
  assert.equal(open('', { language: 'fr', blocked: true }), '/en/');
});

test('page links move to the language root and file links to the site root, but not inside code, pictures or external links', () => {
  const markdown = [
    '[A](flows/overview.md#x) [`b`](home.md) ![c](../_media/c.png) `[d](e.md)`',
    '```',
    '[f](g.md)',
    '```',
    '[h](https://example.org/i.md) [j](#k) [l](m.md "tip")',
    "[PDF](_media/n.pdf ':ignore') `[o](_media/p.pdf)`",
  ].join('\n');
  assert.equal(
    rootPageLinks(markdown, 'de'),
    [
      '[A](/de/flows/overview.md#x) [`b`](/de/) ![c](../_media/c.png) `[d](e.md)`',
      '```',
      '[f](g.md)',
      '```',
      '[h](https://example.org/i.md) [j](#k) [l](/de/m.md "tip")',
      "[PDF](/_media/n.pdf ':ignore') `[o](_media/p.pdf)`",
    ].join('\n'),
  );
  assert.equal(staticHref('/en/home.md'), '/en/');
  assert.equal(staticHref('/en/a/b.md#c'), '/en/a/b#c');
  assert.equal(staticHref('https://example.org/a.md'), 'https://example.org/a.md');
});

test('static markdown has docsify heading ids, resolved pictures and labelled callouts', () => {
  const html = renderMarkdown('# A `b`\n\n## Own :id=own\n\n## A `b`\n\n![p](../_media/p.png)\n\n> [!NOTE]\n> Text', {
    language: 'de',
    page: 'flows/overview',
    nextId: createHeadingIds(),
    parseHeading,
  });
  assert.match(html, /<h1 id="a-b">A <code>b<\/code><\/h1>\n<h2 id="own">Own<\/h2>\n<h2 id="a-b-1">/);
  assert.match(html, /src="\/de\/_media\/p\.png"/);
  assert.match(html, /<strong>Hinweis<\/strong>/);
});

test('page content is inserted literally, also with replacement patterns in it', () => {
  const template = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');
  const content = '<pre>awk "{print $1}" $$ $&#39; $` $&</pre>';
  const page = { language: 'en', title: 'T', description: 'D', baseUrl: '', url: '/en/', sidebar: '' };
  assert.ok(fillTemplate(template, { ...page, alternates: {}, content }).includes(content));
});

test('a folder that is not an earlier build is never emptied', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-site-other-'));
  fs.writeFileSync(path.join(folder, 'notes.txt'), 'keep');
  assert.throws(() => buildDocsSite({ root, outDir: folder }), /not an earlier build/);
  assert.equal(fs.readFileSync(path.join(folder, 'notes.txt'), 'utf8'), 'keep');
  fs.rmSync(folder, { recursive: true });
});

test('pages opened by a click get the same title ending as built ones', () => {
  const app = fs.readFileSync(path.join(root, 'docs/assets/app.js'), 'utf8');
  for (const language of ['en', 'de']) {
    const ending = read(`${language}/getting-started/overview.html`).match(/<title>[^<]*?( \| [^<]+)<\/title>/)[1];
    assert.ok(app.includes(`'${ending}'`), ending);
  }
});

test('pages pair by path, and a changed template fails loudly', () => {
  assert.deepEqual(pairPages(['home', 'devices/mqtt/a', 'only'], ['home', 'mqtt/a']), {
    home: 'home',
    'devices/mqtt/a': 'mqtt/a',
    only: null,
  });
  assert.throws(
    () => fillTemplate('<html></html>', { alternates: {}, title: '', description: '' }),
    /no longer matches/,
  );
});
