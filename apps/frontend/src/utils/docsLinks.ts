const DOCS_LANGUAGES = new Set(['en', 'de']);
const DEFAULT_DOCS_LANGUAGE = 'en';
const PUBLIC_DOCS_URL = 'https://docs.attraccess.com/';

/** The hash route of a docs page, `page` being its path below `docs/<language>` without `.md`. */
function docsRoute(page: string, language: string | undefined): string {
  const normalized = language?.toLowerCase() ?? '';
  return `#/${DOCS_LANGUAGES.has(normalized) ? normalized : DEFAULT_DOCS_LANGUAGE}/${page}`;
}

/** Path of a page in the docs this installation serves. `scripts/checks/docs-links.mjs` checks that the page exists. */
export function installedDocsPath(page: string, language: string | undefined): string {
  return `/docs/${docsRoute(page, language)}`;
}

/** URL of a page in the public docs. `scripts/checks/docs-links.mjs` checks that the page exists. */
export function publicDocsUrl(page: string, language: string | undefined): string {
  return `${PUBLIC_DOCS_URL}${docsRoute(page, language)}`;
}
