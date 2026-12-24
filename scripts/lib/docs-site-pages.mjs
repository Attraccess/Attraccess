// The pages of docs.attraccess.com that have no markdown source: the start page, 404.html and forwards of removed pages.

/**
 * Runs in the browser on the start page. Opens the page an old "#/en/getting-started/overview?id=x" link meant, or the
 * home page in the reader's language. Serialised into assets/old-links.js, so it can't use anything outside itself.
 */
export function forwardOldLinks(win) {
  let stored = null;
  try {
    stored = win.localStorage.getItem('attraccess-docs-lang');
  } catch {
    // Storage blocked: use the browser language.
  }
  const browser = (win.navigator.language || '').toLowerCase().startsWith('de') ? 'de' : 'en';
  const match = /^#\/?(?:(de|en)(?=\/|\?|$))?\/?([^?]*)(\?.*)?$/.exec(win.location.hash);
  const language = match?.[1] ?? (stored === 'de' || stored === 'en' ? stored : browser);
  const name = (match?.[2] ?? '').replace(/\/$/, '').replace(/\.(md|html)$/, '');
  const page = /^(|home|README)$/.test(name) ? 'home' : name;
  // Links without a language used to open in the reader's own: find the page under its name in that language.
  const pages = win.AttraccessDocsPages;
  let target = page;
  for (const english of Object.keys(pages)) {
    if (english === page || pages[english] === page) target = (language === 'en' ? english : pages[english]) ?? page;
  }
  win.location.replace(`/${language}/${target === 'home' ? '' : target}${match?.[3] ?? ''}`);
}

const shell = (title, head, body, language = 'en') => `<!doctype html>
<html lang="${language}">
  <head>
    <meta charset="UTF-8" />
    <title>${title}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${head}
    <link rel="icon" href="/_media/favicon.ico" />
    <style>
      body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 20vh auto; padding: 0 1.5rem; line-height: 1.6; }
      @media (prefers-color-scheme: dark) { body { background: #11191b; color: #e6eced; } a { color: #8fd0dc; } }
    </style>
  </head>
  <body>
${body}
  </body>
</html>
`;

export function startPage(baseUrl) {
  return shell(
    'Attraccess Documentation (English, Deutsch)',
    `<meta name="description" content="Documentation for Attraccess, the machine access control software, in English and German." />
    <link rel="canonical" href="${baseUrl}/en/" />
    <script src="/assets/site-pages.js"></script>
    <script src="/assets/old-links.js"></script>`,
    `    <h1>Attraccess Documentation</h1>
    <p><a href="/en/">English documentation</a></p>
    <p lang="de"><a href="/de/">Deutsche Dokumentation</a></p>`,
  );
}

export function notFoundPage() {
  return shell(
    'Page not found | Attraccess Docs',
    '<meta name="robots" content="noindex" />',
    `    <h1>Page not found</h1>
    <p>This page doesn’t exist or has moved. <a href="/en/">Go to the documentation</a>.</p>
    <h2 lang="de">Seite nicht gefunden</h2>
    <p lang="de">Diese Seite gibt es nicht oder sie ist umgezogen. <a href="/de/">Zur Dokumentation</a>.</p>`,
  );
}

/** Stands at the address of a removed page. GitHub Pages can't redirect; search engines follow this like a redirect. */
export function forwardPage(baseUrl, language, url) {
  const [title, text] =
    language === 'de'
      ? ['Seite umgezogen | Attraccess Doku', 'Diese Seite ist umgezogen. <a href="%">Zur neuen Seite</a>.']
      : ['Page moved | Attraccess Docs', 'This page has moved. <a href="%">Go to the new page</a>.'];
  return shell(
    title,
    `<meta http-equiv="refresh" content="0; url=${url}" />
    <link rel="canonical" href="${baseUrl}${url}" />`,
    `    <p>${text.replace('%', url)}</p>`,
    language,
  );
}
