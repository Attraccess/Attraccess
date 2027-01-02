#!/usr/bin/env node
// Every link from the web app and the plugin pages into the docs must open an existing page: a written-out
// `https://docs.attraccess.com/#/<language>/<page>` or `/docs/#/<language>/<page>`, and the page given to
// `installedDocsPath` / `publicDocsUrl` (apps/frontend/src/utils/docsLinks.ts), which must exist in both languages.
// A written-out link with a `${…}` in its page cannot be checked and is refused: use those helpers.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const LANGUAGES = ['en', 'de'];
const SOURCES = [
  'apps/frontend/src/**/*.{ts,tsx,json}',
  'apps/plugins/*/frontend/src/**/*.{ts,tsx,json}',
  'libs/plugins-frontend-ui/src/**/*.{ts,tsx,json}',
];
const NOT_A_SOURCE = /\.(test|spec)\.tsx?$/;
/** The docs start page has no page name: `<origin>/docs`. */
const WRITTEN_LINK = /(?:https?:\/\/docs\.attraccess\.com|\/docs)\/(?!\*)([^\s'"`<>)]*)/g;
const HELPER_CALL = /\b(?:installedDocsPath|publicDocsUrl)\(\s*(?:'([^']*)'|([^'\s)][^,)]*))/g;

/** The docs pages (`<language>/<page>`) a source links to; `null` stands for a link that names no page. */
export function docsPagesIn(source) {
  const pages = [];
  for (const [link, target] of source.matchAll(WRITTEN_LINK)) {
    if (target === '') continue;
    const route = /^#\/((?:en|de)\/[^?#$]+)(?:[?#]|$)/.exec(target);
    pages.push({ link, page: route ? route[1] : null });
  }
  for (const [link, literal] of source.matchAll(HELPER_CALL)) {
    for (const language of LANGUAGES) pages.push({ link, page: literal ? `${language}/${literal}` : null });
  }
  return pages;
}

export function findBrokenDocsLinks(root) {
  const files = globSync(SOURCES, { cwd: root, exclude: (path) => String(path).includes('node_modules') });
  let links = 0;
  const broken = [];
  for (const file of files.filter((path) => !NOT_A_SOURCE.test(path) && !path.endsWith('utils/docsLinks.ts')).sort()) {
    // A translation file links to the docs of its own language.
    const fileLanguage = /\b(en|de)\.json$/.exec(file)?.[1];
    for (const { link, page } of docsPagesIn(readFileSync(join(root, file), 'utf8'))) {
      links += 1;
      if (!page) broken.push(`${file}: ${link} names no docs page (#/<en|de>/<page>)`);
      else if (fileLanguage && !page.startsWith(`${fileLanguage}/`))
        broken.push(`${file}: ${link} is not ${fileLanguage}`);
      else if (!existsSync(join(root, 'docs', `${page}.md`))) broken.push(`${file}: docs/${page}.md does not exist`);
    }
  }
  return { links, broken };
}

if (import.meta.main) {
  const { links, broken } = findBrokenDocsLinks(resolve(import.meta.dirname, '../..'));
  if (broken.length > 0) {
    console.error(`In-app docs links that open no page:\n${broken.map((line) => `  ${line}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Docs link check passed (${links} links).`);
}
