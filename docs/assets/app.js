// ===== Site mode =====
// docs.attraccess.com is built by scripts/docs/build-docs-site.mjs: every page has its own URL (/en/getting-started/overview)
// and that build adds window.AttraccessDocsPages, a map of all English pages to their German counterpart (or null).
// Without the map (Docker under /docs/, local preview) the pages live behind "#/" in this one HTML file.
var sitePages = window.AttraccessDocsPages || null;

// ===== Storage: browsers that block site data throw on every access; choices then last until the next page =====
var storage = (function () {
  try {
    window.localStorage.getItem('attraccess-docs-lang');
    return window.localStorage;
  } catch (e) {
    return {
      getItem: function () {
        return null;
      },
      setItem: function () {},
      removeItem: function () {},
    };
  }
})();

// ===== i18n: language from the URL of a built page, else from localStorage or the browser =====
var currentLang = (function () {
  var fromPath = sitePages && /^\/(de|en)(\/|$)/.exec(window.location.pathname);
  if (fromPath) return fromPath[1];
  var stored = storage.getItem('attraccess-docs-lang');
  if (['de', 'en'].includes(stored)) return stored;
  var browserLang = (navigator.language || navigator.userLanguage || '').toLowerCase();
  return browserLang.startsWith('de') ? 'de' : 'en';
})();
storage.setItem('attraccess-docs-lang', currentLang);

// ===== Search index: one takes almost 2 MB, and browsers only store a few MB per site =====
// When it doesn't fit, Docsify keeps its expiry date without an index, and then finds nothing until that date. So only
// the index of this language stays: not the other one, and not those of the old "#/" site.
if (sitePages) {
  ['attraccess-docs-de', 'attraccess-docs-en', 'attraccess-docs-pages-' + (currentLang === 'de' ? 'en' : 'de')].forEach(
    function (namespace) {
      storage.removeItem('docsify.search.index/' + namespace);
      storage.removeItem('docsify.search.expires/' + namespace);
    },
  );
  if (!storage.getItem('docsify.search.index/attraccess-docs-pages-' + currentLang))
    storage.removeItem('docsify.search.expires/attraccess-docs-pages-' + currentLang);
}

// Strip language prefix from hash if present (basePath handles language routing)
(function () {
  var hash = window.location.hash || '';
  if (sitePages) {
    // Docsify scrolls to "?id=", not to "#heading".
    if (hash.length > 1) window.history.replaceState(null, '', window.location.pathname + '?id=' + hash.slice(1));
    return;
  }
  var match = hash.match(/^#\/(de|en)(\/.*)?$/);
  if (match) {
    currentLang = match[1];
    storage.setItem('attraccess-docs-lang', currentLang);
    var rest = match[2] || '/';
    window.location.replace(window.location.pathname + '#' + rest);
  }
})();

// Docsify fills its search box from "?s=" without escaping it. Nothing here links to a search, so the parameter is dropped:
// now, and again right before Docsify reads the URL, because another window can change the hash in between.
function dropSearchTerm() {
  var parts = (window.location.search || '') + (window.location.hash || '');
  var clean = parts.replace(/([?&#])s=[^&#]*/g, '$1');
  if (clean !== parts) window.history.replaceState(null, '', window.location.pathname + clean);
}
dropSearchTerm();

// ===== Dark Mode — set on html element so :root CSS variables work =====
var savedTheme = storage.getItem('attraccess-docs-theme');
var theme = savedTheme === 'dark' ? 'dark' : 'light';
document.documentElement.setAttribute('data-theme', theme);

// ===== Resolve base path: works at site root (GitHub Pages) and under /docs/ (Docker) =====
var docsBase = (function () {
  if (sitePages) return '/';
  var path = window.location.pathname;
  if (path.charAt(path.length - 1) !== '/') path += '/';
  return path;
})();

// ===== Phones: the menu lies over the page and there is a bar at the top (responsive.css) =====
var phone = window.matchMedia('(max-width: 767px)');
var TOP_BAR_HEIGHT = 52; // --top-bar-height in responsive.css

// Docsify only knows the class "close" on the body. On phones it means "menu open", on wide screens "menu hidden".
function setUpMenu() {
  var sidebar = document.querySelector('.sidebar');
  var toggle = document.querySelector('button.sidebar-toggle');
  if (!sidebar || !toggle) return;
  var body = document.body;

  function closeMenu() {
    if (phone.matches) body.classList.remove('close');
  }
  function syncMenu() {
    var hasClass = body.classList.contains('close');
    toggle.setAttribute('aria-expanded', String(phone.matches === hasClass));
    document.querySelector('.content').inert = phone.matches && hasClass;
  }

  toggle.setAttribute('aria-label', currentLang === 'de' ? 'Menü' : 'Menu');
  // Docsify closes the menu on every tap. Only a link may do that: a group title just opens or closes its group.
  sidebar.addEventListener('click', function (e) {
    if (!e.target.closest('a[href]')) e.stopPropagation();
  });
  // Not on the document: Safari on iPhones only reports a tap next to the menu to an element that listens itself.
  document.querySelector('main').addEventListener('click', closeMenu);
  document.querySelector('.top-bar').addEventListener('click', closeMenu);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !phone.matches || !body.classList.contains('close')) return;
    closeMenu();
    toggle.focus();
  });
  phone.addEventListener('change', function () {
    body.classList.remove('close');
    syncMenu();
  });
  new MutationObserver(syncMenu).observe(body, { attributes: true, attributeFilter: ['class'] });
  syncMenu();
}

// ===== Docsify Configuration =====
window.$docsify = {
  // Pages with their own URL carry the language in the path, so Docsify works from the site root there.
  name: '<img src="' + docsBase + '_media/logo.png" alt="Logo" width="28"> Attraccess',
  repo: 'https://github.com/Attraccess/Attraccess',
  nameLink: sitePages ? '/' + currentLang + '/' : window.location.pathname,
  homepage: sitePages ? currentLang + '/home.md' : 'home.md',
  alias: sitePages ? { '/(de|en)/': '/$1/home', '/(de|en)/.*_sidebar.md': '/$1/_sidebar.md' } : {},
  loadSidebar: '_sidebar.md',
  loadNavbar: false,
  coverpage: sitePages ? { '/de/': 'coverpage.md', '/en/': 'coverpage.md' } : 'coverpage.md',
  onlyCover: false,
  subMaxLevel: 3,
  auto2top: true,
  topMargin: phone.matches ? TOP_BAR_HEIGHT + 12 : 0, // Headings opened by a link stop below the bar.
  basePath: sitePages ? docsBase : docsBase + currentLang + '/',
  search: {
    maxAge: 86400000,
    paths: 'auto',
    placeholder: currentLang === 'de' ? 'Suchen...' : 'Search...',
    noData: currentLang === 'de' ? 'Keine Ergebnisse' : 'No results',
    depth: 4,
    hideOtherSidebarContent: false,
    namespace: (sitePages ? 'attraccess-docs-pages-' : 'attraccess-docs-') + currentLang,
  },
  pagination: {
    previousText: currentLang === 'de' ? 'Zurück' : 'Previous',
    nextText: currentLang === 'de' ? 'Weiter' : 'Next',
    crossChapter: true,
    crossChapterText: true,
  },
  copyCode: {
    buttonText: currentLang === 'de' ? 'Kopieren' : 'Copy',
    errorText: currentLang === 'de' ? 'Fehler' : 'Error',
    successText: currentLang === 'de' ? 'Kopiert!' : 'Copied!',
  },
  // Titles of the note, tip, warning and important boxes.
  'flexible-alerts': {
    note: { label: currentLang === 'de' ? 'Hinweis' : 'Note' },
    tip: { label: currentLang === 'de' ? 'Tipp' : 'Tip' },
    warning: { label: currentLang === 'de' ? 'Achtung' : 'Warning' },
    // Not one of the plugin's own types: without an icon and a class it would show as plain text.
    important: {
      label: currentLang === 'de' ? 'Wichtig' : 'Important',
      icon: 'icon-attention',
      className: 'attention',
    },
  },
  themeable: {
    readyTransition: true,
    responsiveTables: true,
  },
  tabs: {
    persist: true,
    sync: true,
    theme: 'classic',
  },
  routerMode: sitePages ? 'history' : 'hash',
  plugins: [
    function (hook, vm) {
      hook.init(function () {
        dropSearchTerm();
        rememberScroll();
      });
      hook.mounted(setUpMenu);
      hook.afterEach(wrapTables);
      hook.doneEach(function () {
        updateLangSwitcher();
        updatePageHead();
        restoreScroll();
        drawDiagrams();
      });
    },
  ],
};

// content.css keeps tables at display: table so they span the content column, which turns off the theme's
// own table scrolling. Each rendered table gets a scroll container instead, so a wide table scrolls rather
// than being clipped by the column.
function wrapTables(html) {
  return html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/g, function (table) {
    return '<div class="table-scroll">' + table + '</div>';
  });
}

// ===== Diagrams: ```mermaid code blocks become drawings =====
// Mermaid is large, so it is only loaded on pages with a diagram. If it can't be loaded, the diagram stays readable text.
var MERMAID = {
  src: 'https://cdn.jsdelivr.net/npm/mermaid@13.0.0/dist/mermaid.min.js',
  integrity: 'sha384-TxQHtmX41zT7+Usuq2Lc2q3Scx8O5jnvSSzQp9Gc4i6ikEsihcZ8gi3eLehP3b5F',
};
var mermaidLoading = null;
function loadMermaid() {
  mermaidLoading =
    mermaidLoading ||
    new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = MERMAID.src;
      script.integrity = MERMAID.integrity;
      script.crossOrigin = 'anonymous';
      script.onload = function () {
        resolve(window.mermaid);
      };
      script.onerror = function () {
        mermaidLoading = null;
        reject(new Error('Mermaid could not be loaded'));
      };
      document.head.appendChild(script);
    });
  return mermaidLoading;
}

/** Colours of the docs theme, so a diagram matches the page in light and dark mode. */
function diagramTheme() {
  var dark = document.documentElement.getAttribute('data-theme') === 'dark';
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    // Mermaid measures the labels outside the page content, so it needs the font by name.
    fontFamily: window.getComputedStyle(document.body).fontFamily,
    flowchart: { padding: 14 },
    themeVariables: dark
      ? {
          darkMode: true,
          background: '#141c1f',
          primaryColor: '#1d3b42',
          primaryTextColor: '#e6eeee',
          primaryBorderColor: '#5fb3c2',
          secondaryColor: '#2c3438',
          tertiaryColor: '#1a2326',
          lineColor: '#8fa5aa',
          textColor: '#e6eeee',
          noteBkgColor: '#3a3420',
          noteTextColor: '#f3ead0',
          noteBorderColor: '#a98f45',
        }
      : {
          background: '#ffffff',
          primaryColor: '#e3f0f2',
          primaryTextColor: '#202b30',
          primaryBorderColor: '#256d7b',
          secondaryColor: '#f4f6f6',
          tertiaryColor: '#fafbfb',
          lineColor: '#536369',
          textColor: '#202b30',
          noteBkgColor: '#fdf6e0',
          noteTextColor: '#202b30',
          noteBorderColor: '#c9a94f',
        },
  };
}

var diagramCount = 0;
function drawDiagrams() {
  document.querySelectorAll('.markdown-section pre[data-lang="mermaid"]').forEach(function (block) {
    var code = block.querySelector('code') || block;
    var figure = document.createElement('div');
    figure.className = 'diagram';
    figure.diagramSource = code.textContent;
    figure.textBlock = block;
    drawDiagram(figure);
  });
}
function drawDiagram(figure) {
  return loadMermaid()
    .then(function (mermaid) {
      mermaid.initialize(diagramTheme());
      return mermaid.render('diagram-' + ++diagramCount, figure.diagramSource);
    })
    .then(function (result) {
      figure.innerHTML = result.svg;
      if (figure.textBlock.parentNode) figure.textBlock.parentNode.replaceChild(figure, figure.textBlock);
    })
    .catch(function (error) {
      console.warn('Diagram shown as text:', error);
    });
}
function redrawDiagrams() {
  document.querySelectorAll('.markdown-section .diagram').forEach(drawDiagram);
}

// ===== Language Switching =====
// The URL of the page shown now in another language, or that language's home page if it has no counterpart.
function counterpartUrl(lang) {
  var page = window.location.pathname.replace(/^\/(de|en)\/?/, '').replace(/\.html$/, '') || 'home';
  var counterpart = null;
  Object.keys(sitePages).forEach(function (english) {
    var german = sitePages[english];
    if ((currentLang === 'en' ? english : german) === page) counterpart = lang === 'en' ? english : german;
  });
  return (lang === 'de' ? '/de/' : '/en/') + (counterpart && counterpart !== 'home' ? counterpart : '');
}

// Docsify sets its own title, and moves between pages without loading them. The page that was loaded gets its built
// title back; for pages opened from there, title and canonical URL follow.
var loadedPage = { path: window.location.pathname, title: document.title };
function updatePageHead() {
  if (!sitePages) return;
  var canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    loadedPage.canonical = loadedPage.canonical || canonical.getAttribute('href');
    canonical.setAttribute(
      'href',
      window.location.pathname === loadedPage.path
        ? loadedPage.canonical
        : window.location.origin + window.location.pathname,
    );
  }
  var heading = document.querySelector('.markdown-section h1');
  if (window.location.pathname === loadedPage.path) document.title = loadedPage.title;
  else if (heading)
    document.title = heading.textContent.trim() + (currentLang === 'de' ? ' | Attraccess Doku' : ' | Attraccess Docs');
}

// Docsify empties the built page before it shows its own version, which loses the reader's place.
var readingAt = 0;
function rememberScroll() {
  if (sitePages && !/[?&]id=/.test(window.location.search)) readingAt = window.scrollY;
}
function restoreScroll() {
  if (readingAt) window.scrollTo({ top: readingAt, behavior: 'instant' });
  readingAt = 0;
}

// Returns true when the language changes (the page then reloads after delayMs).
function setLanguage(lang, delayMs) {
  if (['de', 'en'].indexOf(lang) === -1 || lang === currentLang) return false;
  storage.setItem('attraccess-docs-lang', lang);
  window.setTimeout(function () {
    if (sitePages) window.location.assign(counterpartUrl(lang));
    else window.location.reload();
  }, delayMs || 0);
  return true;
}

// Opens a docs page by its language-prefixed path (e.g. "en/getting-started/overview.md") and returns
// { reloading }. Other-language pages get the "#/<lang>/..." hash handled at load, then a reload after
// delayMs. pushState does not fire hashchange, so Docsify never tries the route under the old language.
function navigateDocs(path, delayMs) {
  var parts = /^(de|en)\/((?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9_-]*)\.md$/.exec(path);
  if (!parts) throw new Error('Not a documentation page path: ' + path);
  var route = parts[2] === 'home' ? '' : parts[2];
  if (sitePages) {
    storage.setItem('attraccess-docs-lang', parts[1]);
    window.setTimeout(function () {
      window.location.assign('/' + parts[1] + '/' + route);
    }, delayMs || 0);
    return { reloading: true };
  }
  if (parts[1] === currentLang) {
    window.location.hash = '#/' + route;
    return { reloading: false };
  }
  window.history.pushState(null, '', window.location.pathname + '#/' + parts[1] + '/' + route);
  setLanguage(parts[1], delayMs);
  return { reloading: true };
}

// Small API for scripts such as webmcp.js
window.AttraccessDocs = {
  docsBase: docsBase,
  getLanguage: function () {
    return currentLang;
  },
  setLanguage: setLanguage,
  navigate: navigateDocs,
};

function updateLangSwitcher() {
  var links = document.querySelectorAll('.lang-switcher a');
  links.forEach(function (link) {
    link.classList.toggle('active', link.getAttribute('data-lang') === currentLang);
    if (sitePages) link.setAttribute('href', counterpartUrl(link.getAttribute('data-lang')));
  });
}
updateLangSwitcher();
document.getElementById('topBarName').setAttribute('href', window.$docsify.nameLink);

document.getElementById('langSwitcher').addEventListener('click', function (e) {
  if (sitePages) e.stopPropagation(); // Docsify would open the link itself, with the settings of this language.
  if (sitePages && (e.ctrlKey || e.metaKey || e.shiftKey)) return; // The link opens in a new tab or window.
  e.preventDefault();
  var langEl = e.target.closest ? e.target.closest('a[data-lang]') : e.target;
  var lang = langEl ? langEl.getAttribute('data-lang') : null;
  if (!lang) return;
  setLanguage(lang, 0);
});

// ===== Theme Toggle — set on html element =====
var toggleBtn = document.getElementById('themeToggle');
toggleBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
toggleBtn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
toggleBtn.setAttribute('aria-label', currentLang === 'de' ? 'Farbmodus wechseln' : 'Toggle color mode');

toggleBtn.addEventListener('click', function () {
  var current = document.documentElement.getAttribute('data-theme');
  var next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  storage.setItem('attraccess-docs-theme', next);
  toggleBtn.textContent = next === 'dark' ? '☀️' : '🌙';
  toggleBtn.setAttribute('aria-pressed', next === 'dark' ? 'true' : 'false');
  redrawDiagrams();
});
