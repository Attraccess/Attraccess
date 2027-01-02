#!/usr/bin/env node
// Builds docs.attraccess.com from docs/: one HTML file per page with its content, title, description, canonical URL
// and language alternates, plus sitemap.xml, robots.txt and 404.html. Search engines and AI crawlers can't read pages
// behind "#/", and a static host never sees that part of the URL.
// In the browser Docsify takes over as before (search, tabs, dark mode), see docs/assets/app.js. Old "#/en/..." links
// are forwarded by the start page. The copy inside the Docker image doesn't use this build.
//
//   node scripts/docs/build-docs-site.mjs [output folder, default dist/docs-site]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHeadingIds, parseHeading, proseLines } from '../lib/docs-markdown.mjs';
import { forwardOldLinks, forwardPage, notFoundPage, startPage } from '../lib/docs-site-pages.mjs';
import { escapeHtml, renderMarkdown } from '../lib/docs-site-markdown.mjs';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const { findDescriptions, pageTitle, parseSidebar, stripDescriptions } = require('../../docs/assets/webmcp.js');

const LANGUAGES = ['en', 'de'];
const HOME_TITLES = { en: 'Attraccess Documentation', de: 'Attraccess Dokumentation' };
// docs/assets/app.js uses the same endings when it changes the page.
const TITLE_ENDINGS = { en: 'Attraccess Docs', de: 'Attraccess Doku' };
const MAX_DESCRIPTION_LENGTH = 200;
/** Removed or renamed pages that search engines and old links still know -> the page that replaced them. */
const REMOVED_PAGES = {
  'en/devices/self-defined-devices': 'en/devices/overview',
  'de/devices/self-defined-devices': 'de/devices/overview',
};

/** Page path without language and extension, e.g. "getting-started/overview". */
function pagesOf(docsDir, language) {
  const root = path.join(docsDir, language);
  return fs
    .readdirSync(root, { recursive: true })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.endsWith('.md') && !path.basename(file).startsWith('_') && file !== 'coverpage.md')
    .map((file) => file.slice(0, -'.md'.length))
    .sort();
}

/** English page -> German counterpart or null. The MQTT pages are the only ones in different folders. */
export function pairPages(english, german) {
  const germanPages = new Set(german);
  return Object.fromEntries(
    english.map((page) => [page, [page, page.replace(/^devices\//, '')].find((name) => germanPages.has(name)) ?? null]),
  );
}

export const pageUrl = (language, page) => `/${language}/${page === 'home' ? '' : page}`;

/**
 * Page links are written from the language root ("flows/overview.md"); on the built site that root is /en/ or /de/.
 * The home page is that root itself: Docsify would open "home.md" as /en/home, an address the server doesn't have.
 * Links to files ("_media/x.pdf ':ignore'") are written from the docs folder, which is the root of the site.
 */
export function rootPageLinks(markdown, language) {
  const lines = markdown.split('\n');
  for (const { line, number } of proseLines(markdown)) {
    lines[number - 1] = line
      .split(/(`[^`]*`)/)
      .map((part) =>
        part.startsWith('`')
          ? part
          : part
              .replace(/(\]\()\/?((?![a-z][a-z0-9+.-]*:|[#.])[^)\s]*\.md)(?=[#?)\s])/gi, `$1/${language}/$2`)
              .replace(`](/${language}/home.md`, `](/${language}/`)
              .replace(/\]\(_media\//g, '](/_media/'),
      )
      .join('');
  }
  return lines.join('\n');
}

/** Description for a page outside the sidebar, which needs no llms-description: the start of its first paragraph. */
function firstSentences(markdown) {
  const lines = proseLines(markdown).map(({ line }) => line);
  const start = lines.findIndex((line) => /^[A-Za-zÄÖÜ]/.test(line));
  const length = lines.slice(start).findIndex((line) => !line.trim());
  const paragraph = start < 0 ? '' : lines.slice(start, length < 0 ? undefined : start + length).join(' ');
  const text = paragraph.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '');
  return text.length <= MAX_DESCRIPTION_LENGTH
    ? text
    : `${text.slice(0, text.lastIndexOf(' ', MAX_DESCRIPTION_LENGTH))} …`;
}

/** Day a page last changed, from git. Null in a shallow clone, where every file would get the same wrong date. */
function lastChanges(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const dates = new Map();
  try {
    if (git('rev-parse', '--is-shallow-repository').trim() !== 'false') return dates;
    let date = '';
    for (const line of git('log', '--no-renames', '--format=@%cs', '--name-only', '--', 'docs').split('\n')) {
      if (line.startsWith('@')) date = line.slice(1);
      else if (line && !dates.has(line)) dates.set(line, date);
    }
  } catch {
    // Not a git checkout: the sitemap simply has no dates.
  }
  return dates;
}

/** The docs/index.html everybody edits, with root-relative assets and one page's head and content. */
export function fillTemplate(
  template,
  { language, page, title, description, baseUrl, url, alternates, sidebar, content },
) {
  const head = [
    // Docsify loads both again. Preloaded, they are there when it clears the page, which then doesn't go blank.
    ...[`${page}.md`, '_sidebar.md'].map(
      (file) => `<link rel="preload" as="fetch" crossorigin href="/${language}/${file}" />`,
    ),
    `<link rel="canonical" href="${baseUrl}${url}" />`,
    ...Object.entries(alternates).map(
      ([code, href]) => `<link rel="alternate" hreflang="${code}" href="${baseUrl}${href}" />`,
    ),
    '<meta property="og:type" content="article" />',
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    ...(description ? [`<meta property="og:description" content="${escapeHtml(description)}" />`] : []),
    `<meta property="og:url" content="${baseUrl}${url}" />`,
  ];
  const replacements = [
    [/<html lang="[^"]*"/, `<html lang="${language}"`],
    [/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`],
    [
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
      (description ? `<meta name="description" content="${escapeHtml(description)}" />\n    ` : '') +
        head.join('\n    '),
    ],
    [
      /<div id="app">[^<]*<\/div>/,
      // The markup Docsify renders too, so its theme already applies to the static content.
      `<div id="app"><main><aside class="sidebar"><div class="sidebar-nav">${sidebar}</div></aside><section class="content"><article class="markdown-section" id="main">${content}</article></section></main></div>`,
    ],
    [
      /<script src="\.\/assets\/app\.js">/,
      '<script src="./assets/site-pages.js"></script>\n    <script src="./assets/app.js">',
    ],
  ];
  replacements.push([/id="topBarName" href="[^"]*"/, `id="topBarName" href="/${language}/"`]);
  for (const code of LANGUAGES) {
    const href = alternates[code] ?? `/${code}/`;
    replacements.push([
      new RegExp(`href="#" data-lang="${code}"( class="active")?`),
      `href="${href}" data-lang="${code}"${code === language ? ' class="active"' : ''}`,
    ]);
  }
  let html = template;
  for (const [pattern, replacement] of replacements) {
    if (!pattern.test(html))
      throw new Error(`docs/index.html no longer matches ${pattern}; update scripts/docs/build-docs-site.mjs`);
    // A function, not a string: page content such as "$&" in a shell example has to stay as it is.
    html = html.replace(pattern, () => replacement);
  }
  return html.replace(/(href|src)="(?:\.\/)?(assets|_media)\//g, '$1="/$2/');
}

function sitemapXml(baseUrl, entries) {
  const items = entries.map(
    ({ url, lastmod, alternates }) =>
      `  <url>\n    <loc>${baseUrl}${url}</loc>\n` +
      (lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : '') +
      Object.entries(alternates)
        .map(([code, href]) => `    <xhtml:link rel="alternate" hreflang="${code}" href="${baseUrl}${href}"/>\n`)
        .join('') +
      '  </url>',
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${items.join('\n')}\n</urlset>\n`;
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function buildLanguage({ docsDir, outDir, baseUrl, template, language, pages, alternatesOf, dates }) {
  const sidebarSource = fs.readFileSync(path.join(docsDir, language, '_sidebar.md'), 'utf8');
  const listed = new Set(parseSidebar(sidebarSource).map((entry) => entry.href.replace(/\.md$/, '')));
  const sidebarMarkdown = rootPageLinks(sidebarSource, language);
  write(path.join(outDir, language, '_sidebar.md'), sidebarMarkdown);
  const cover = fs.readFileSync(path.join(docsDir, language, 'coverpage.md'), 'utf8');
  write(path.join(outDir, language, 'coverpage.md'), rootPageLinks(cover, language));
  const sidebar = renderMarkdown(sidebarMarkdown, { language, page: 'home' });

  const sources = pages.map((page) => {
    const markdown = fs.readFileSync(path.join(docsDir, language, `${page}.md`), 'utf8');
    return { page, markdown, title: pageTitle(markdown) || page };
  });

  return sources.map(({ page, markdown, title }) => {
    const rooted = rootPageLinks(markdown, language);
    write(path.join(outDir, language, `${page}.md`), rooted);
    const url = pageUrl(language, page);
    const alternates = alternatesOf(language, page);
    const content = renderMarkdown(stripDescriptions(rooted), {
      language,
      page,
      nextId: createHeadingIds(),
      parseHeading,
    });
    const html = fillTemplate(template, {
      language,
      page,
      title: page === 'home' ? HOME_TITLES[language] : `${title} | ${TITLE_ENDINGS[language]}`,
      description: findDescriptions(markdown)[0] ?? firstSentences(markdown),
      baseUrl,
      url,
      alternates,
      sidebar,
      content,
    });
    write(path.join(outDir, language, page === 'home' ? 'index.html' : `${page}.html`), html);
    return {
      url,
      alternates,
      lastmod: dates.get(`docs/${language}/${page}.md`),
      listed: page === 'home' || listed.has(page),
    };
  });
}

function writeForwards(outDir, baseUrl) {
  for (const [from, to] of Object.entries(REMOVED_PAGES)) {
    if (fs.existsSync(path.join(outDir, `${from}.html`))) throw new Error(`REMOVED_PAGES: ${from} is a page again`);
    if (!fs.existsSync(path.join(outDir, `${to}.html`))) throw new Error(`REMOVED_PAGES: ${to} doesn't exist`);
    write(path.join(outDir, `${from}.html`), forwardPage(baseUrl, from.slice(0, 2), `/${to}`));
  }
}

/** Builds the site for the checkout at `root` into `outDir` and returns the sitemap entries. */
export function buildDocsSite({ root = repoRoot, outDir = path.join(root, 'dist/docs-site') } = {}) {
  const docsDir = path.join(root, 'docs');
  const baseUrl = `https://${fs.readFileSync(path.join(docsDir, 'CNAME'), 'utf8').trim()}`;
  const template = fs.readFileSync(path.join(docsDir, 'index.html'), 'utf8');
  const pages = Object.fromEntries(LANGUAGES.map((language) => [language, pagesOf(docsDir, language)]));
  const pairs = pairPages(pages.en, pages.de);
  const germanToEnglish = new Map(Object.entries(pairs).map(([english, german]) => [german, english]));
  const alternatesOf = (language, page) => {
    const english = language === 'en' ? page : germanToEnglish.get(page);
    const german = language === 'de' ? page : pairs[page];
    if (!english || !german) return {};
    return { en: pageUrl('en', english), de: pageUrl('de', german), 'x-default': pageUrl('en', english) };
  };

  // The folder is emptied first, so it must not be something else, such as docs/ itself.
  if (
    fs.existsSync(outDir) &&
    fs.readdirSync(outDir).length &&
    !fs.existsSync(path.join(outDir, 'assets/site-pages.js'))
  )
    throw new Error(`${outDir} is not empty and not an earlier build of the docs site`);
  fs.rmSync(outDir, { recursive: true, force: true });
  // First, so that a build that fails later is still recognised as one.
  write(path.join(outDir, 'assets/site-pages.js'), `window.AttraccessDocsPages = ${JSON.stringify(pairs)};\n`);
  // Pictures live once in /_media; the pages also reach them through the docs/<lang>/_media links.
  for (const name of ['_media', 'assets', 'development', 'CNAME', '.nojekyll', 'llms.txt']) {
    fs.cpSync(path.join(docsDir, name), path.join(outDir, name), { recursive: true });
  }
  for (const language of LANGUAGES) {
    fs.cpSync(path.join(docsDir, '_media'), path.join(outDir, language, '_media'), { recursive: true });
  }

  const dates = lastChanges(root);
  const entries = LANGUAGES.flatMap((language) =>
    buildLanguage({ docsDir, outDir, baseUrl, template, language, pages: pages[language], alternatesOf, dates }),
  ).filter((entry) => entry.listed);

  writeForwards(outDir, baseUrl);
  write(path.join(outDir, 'assets/old-links.js'), `(${forwardOldLinks.toString()})(window);\n`);
  write(path.join(outDir, 'index.html'), startPage(baseUrl));
  write(path.join(outDir, '404.html'), notFoundPage());
  write(path.join(outDir, 'sitemap.xml'), sitemapXml(baseUrl, entries));
  write(path.join(outDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${baseUrl}/sitemap.xml\n`);
  return entries;
}

if (import.meta.main) {
  const outDir = path.resolve(process.argv[2] ?? path.join(repoRoot, 'dist/docs-site'));
  console.log(`Built ${buildDocsSite({ outDir }).length} pages into ${outDir}`);
}
