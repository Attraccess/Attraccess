import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const appPath = require.resolve('../../docs/assets/app.js');
const GLOBALS = ['window', 'document', 'navigator', 'MutationObserver'];
const originalGlobals = Object.fromEntries(
  GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
);

// app.js reads the browser globals at load time and again in its event handlers, so the stubs stay
// installed until the test ends.
afterEach(() => {
  for (const name of GLOBALS) {
    if (originalGlobals[name]) Object.defineProperty(globalThis, name, originalGlobals[name]);
    else delete globalThis[name];
  }
});

function element(attributes = {}) {
  const listeners = {};
  return {
    attributes,
    listeners,
    textContent: '',
    classList: { toggle: (name, on) => (attributes[`class:${name}`] = on) },
    getAttribute: (name) => (name in attributes ? attributes[name] : null),
    setAttribute: (name, value) => (attributes[name] = value),
    addEventListener: (type, listener) => (listeners[type] = listener),
  };
}

/** Loads docs/assets/app.js with a stubbed browser and returns the stubs and what it recorded. */
function loadApp({
  stored = {},
  hash = '',
  search = '',
  pathname = '/',
  browserLanguage = 'en-US',
  pages,
  elements = {},
  blocked = false,
  phone = false,
} = {}) {
  const storage = { ...stored };
  const calls = { replace: [], replaceState: [], assign: [], pushState: [], timers: [], reloads: 0 };
  const links = [element({ 'data-lang': 'de' }), element({ 'data-lang': 'en' })];
  const switcher = element();
  const toggle = element();
  const topBarName = element();
  const root = element();
  const location = {
    hash,
    search,
    pathname,
    origin: 'https://docs.example',
    replace: (url) => calls.replace.push(url),
    assign: (url) => calls.assign.push(url),
    reload: () => (calls.reloads += 1),
  };
  const window = {
    location,
    ...(pages && { AttraccessDocsPages: pages }),
    history: {
      pushState: (state, title, url) => calls.pushState.push(url),
      replaceState: (state, title, url) => calls.replaceState.push(url),
    },
    setTimeout: (callback, delay) => calls.timers.push({ callback, delay }),
    matchMedia: () => ({ matches: phone, addEventListener: () => {} }),
  };
  Object.defineProperty(window, 'localStorage', {
    get: () => {
      if (blocked) throw new Error('blocked');
      return {
        getItem: (key) => (key in storage ? storage[key] : null),
        setItem: (key, value) => (storage[key] = String(value)),
        removeItem: (key) => delete storage[key],
      };
    },
  });
  const globals = {
    window,
    navigator: { language: browserLanguage },
    document: {
      documentElement: root,
      title: 'Built title',
      querySelector: (selector) => elements[selector] ?? null,
      querySelectorAll: (selector) => (selector.startsWith('.lang-switcher') ? links : (elements[selector] ?? [])),
      getElementById: (id) => ({ langSwitcher: switcher, themeToggle: toggle, topBarName })[id],
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  delete require.cache[appPath];
  require(appPath);
  delete require.cache[appPath];
  const runTimers = () => calls.timers.splice(0).forEach((timer) => timer.callback());
  return {
    window,
    location,
    storage,
    calls,
    links,
    switcher,
    toggle,
    topBarName,
    root,
    runTimers,
    api: window.AttraccessDocs,
  };
}

test('picks the stored language, else the browser language, and builds the Docsify config', () => {
  const stored = loadApp({ stored: { 'attraccess-docs-lang': 'de' }, pathname: '/docs' });
  assert.equal(stored.api.getLanguage(), 'de');
  assert.equal(stored.api.docsBase, '/docs/');
  assert.equal(stored.window.$docsify.basePath, '/docs/de/');
  assert.equal(stored.window.$docsify.search.namespace, 'attraccess-docs-de');
  assert.equal(loadApp({ browserLanguage: 'de-AT' }).api.getLanguage(), 'de');
  const english = loadApp({ stored: { 'attraccess-docs-lang': 'fr' } });
  assert.equal(english.api.getLanguage(), 'en');
  assert.equal(english.storage['attraccess-docs-lang'], 'en');
  assert.equal(english.window.$docsify.basePath, '/en/');
});

test('blocked storage still configures Docsify, and the theme toggle and language switch work', () => {
  const app = loadApp({ blocked: true, browserLanguage: 'de-DE' });
  assert.equal(app.window.$docsify.basePath, '/de/');
  app.toggle.listeners.click();
  assert.equal(app.root.attributes['data-theme'], 'dark');
  const built = loadApp({ blocked: true, pages: PAGES, pathname: '/en/flows/overview' });
  built.api.setLanguage('de', 0);
  built.runTimers();
  assert.deepEqual(built.calls.assign, ['/de/flows/overview']);
});

test('a "#/<lang>/..." hash switches the language and strips the prefix', () => {
  const app = loadApp({
    stored: { 'attraccess-docs-lang': 'de' },
    hash: '#/en/getting-started/overview',
    pathname: '/docs/',
  });
  assert.equal(app.api.getLanguage(), 'en');
  assert.equal(app.storage['attraccess-docs-lang'], 'en');
  assert.deepEqual(app.calls.replace, ['/docs/#/getting-started/overview']);
  assert.deepEqual(loadApp({ hash: '#/de' }).calls.replace, ['/#/']);
  assert.deepEqual(loadApp({ hash: '#/guides/de' }).calls.replace, []);
});

test('setLanguage stores another language and reloads after the delay', () => {
  const app = loadApp();
  assert.equal(app.api.setLanguage('en', 0), false);
  assert.equal(app.api.setLanguage('fr', 0), false);
  assert.deepEqual(app.calls.timers, []);
  assert.equal(app.api.setLanguage('de', 150), true);
  assert.equal(app.storage['attraccess-docs-lang'], 'de');
  assert.equal(app.calls.timers[0].delay, 150);
  assert.equal(app.calls.reloads, 0, 'the reload waits for the timer');
  app.runTimers();
  assert.equal(app.calls.reloads, 1);
  app.api.setLanguage('de');
  assert.equal(app.calls.timers[0].delay, 0);
});

test('navigate opens same-language pages by hash and other-language pages with a reload', () => {
  const app = loadApp({ pathname: '/docs/' });
  assert.deepEqual(app.api.navigate('en/getting-started/overview.md', 150), { reloading: false });
  assert.equal(app.location.hash, '#/getting-started/overview');
  assert.deepEqual(app.api.navigate('en/home.md'), { reloading: false });
  assert.equal(app.location.hash, '#/');
  assert.deepEqual(app.calls.pushState, []);

  assert.deepEqual(app.api.navigate('de/setup/first-time-setup.md', 150), { reloading: true });
  assert.equal(app.location.hash, '#/', 'the hash is not set, so Docsify does not route under the old language');
  assert.deepEqual(app.calls.pushState, ['/docs/#/de/setup/first-time-setup']);
  assert.equal(app.storage['attraccess-docs-lang'], 'de');
  assert.equal(app.calls.timers[0].delay, 150);
  app.api.navigate('de/home.md', 150);
  assert.equal(app.calls.pushState[1], '/docs/#/de/');

  for (const path of [
    'en/a.html.md',
    'xx/a.md',
    'en/a',
    'en/../a.md',
    'en/api/me:x.md',
    'en/_sidebar.md',
    'en//a.md',
    undefined,
  ]) {
    assert.throws(() => app.api.navigate(path), /Not a documentation page path/, String(path));
  }
});

test('the language switcher, its highlight and the theme toggle work', () => {
  const app = loadApp({ stored: { 'attraccess-docs-theme': 'dark' } });
  assert.deepEqual(
    app.links.map((link) => link.attributes['class:active']),
    [false, true],
  );
  const plugin = app.window.$docsify.plugins[0];
  let doneEach;
  plugin({ init: () => {}, mounted: () => {}, afterEach: () => {}, doneEach: (callback) => (doneEach = callback) });
  doneEach();

  let prevented = 0;
  const click = (target) => app.switcher.listeners.click({ preventDefault: () => (prevented += 1), target });
  click({ closest: () => null });
  click({ closest: () => app.links[1] });
  assert.deepEqual(app.calls.timers, [], 'clicking the active language does nothing');
  click(app.links[0]);
  assert.equal(prevented, 3);
  assert.equal(app.storage['attraccess-docs-lang'], 'de');
  assert.equal(app.calls.timers[0].delay, 0);

  assert.equal(app.root.attributes['data-theme'], 'dark');
  assert.equal(app.toggle.textContent, '☀️');
  app.toggle.listeners.click();
  assert.equal(app.root.attributes['data-theme'], 'light');
  assert.equal(app.storage['attraccess-docs-theme'], 'light');
  assert.equal(app.toggle.textContent, '🌙');
  assert.equal(app.toggle.attributes['aria-pressed'], 'false');
  app.toggle.listeners.click();
  assert.equal(app.root.attributes['data-theme'], 'dark');
});

test('every rendered table gets a scroll container so wide tables scroll instead of being clipped', () => {
  const plugin = loadApp().window.$docsify.plugins[0];
  let afterEach;
  plugin({ init: () => {}, mounted: () => {}, afterEach: (callback) => (afterEach = callback), doneEach: () => {} });
  const table = (body) =>
    `<table>\n<thead><tr><th>A</th></tr></thead>\n<tbody><tr><td>${body}</td></tr></tbody>\n</table>`;
  assert.equal(
    afterEach(`<p>x</p>${table('1')}<p>y</p>${table('2')}`),
    `<p>x</p><div class="table-scroll">${table('1')}</div><p>y</p><div class="table-scroll">${table('2')}</div>`,
  );
  assert.equal(
    afterEach('<table class="x"><tr><td>1</td></tr></table>'),
    '<div class="table-scroll"><table class="x"><tr><td>1</td></tr></table></div>',
  );
  assert.equal(afterEach('<p>no table, <code>&lt;table&gt;</code></p>'), '<p>no table, <code>&lt;table&gt;</code></p>');
});

// docs.attraccess.com: built pages with their own URLs (scripts/docs/build-docs-site.mjs)
const PAGES = { home: 'home', 'flows/overview': 'flows/overview', 'devices/mqtt/a': 'mqtt/a', 'led-guide': null };

test('a built page takes its language from the URL and lets Docsify route by path', () => {
  const app = loadApp({ pages: PAGES, pathname: '/de/flows/overview', stored: { 'attraccess-docs-lang': 'en' } });
  assert.equal(app.api.getLanguage(), 'de');
  assert.equal(app.storage['attraccess-docs-lang'], 'de');
  assert.equal(app.api.docsBase, '/');
  const { routerMode, basePath, homepage, nameLink, search } = app.window.$docsify;
  assert.deepEqual([routerMode, basePath, homepage, nameLink], ['history', '/', 'de/home.md', '/de/']);
  const { alias, coverpage } = app.window.$docsify;
  const sidebarOf = (route) => route.replace(new RegExp('^/(de|en)/.*_sidebar.md$'), alias['/(de|en)/.*_sidebar.md']);
  assert.equal(sidebarOf('/de/flows/_sidebar.md'), '/de/_sidebar.md');
  assert.deepEqual(Object.keys(coverpage), ['/de/', '/en/']);
  assert.equal(search.namespace, 'attraccess-docs-pages-de', 'never reads the index of the old "#/" site');
  assert.equal(loadApp().window.$docsify.routerMode, 'hash');
});

test('note, tip and warning boxes have titles in the language of the page', () => {
  const titles = (lang) => {
    const { note, tip, warning } = loadApp({ stored: { 'attraccess-docs-lang': lang } }).window.$docsify[
      'flexible-alerts'
    ];
    return [note.label, tip.label, warning.label];
  };
  assert.deepEqual(titles('de'), ['Hinweis', 'Tipp', 'Achtung']);
  assert.deepEqual(titles('en'), ['Note', 'Tip', 'Warning']);
});

test('an anchor on a built page becomes the "?id=" Docsify scrolls to', () => {
  const app = loadApp({ pages: PAGES, pathname: '/en/flows/overview', hash: '#nodes' });
  assert.deepEqual(app.calls.replaceState, ['/en/flows/overview?id=nodes']);
  assert.deepEqual(loadApp({ pages: PAGES, pathname: '/en/' }).calls.replaceState, []);
});

test('a search term in the URL never reaches Docsify', () => {
  const attack = 's=%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E';
  const built = loadApp({ pages: PAGES, pathname: '/en/', search: `?id=a&${attack}` });
  assert.deepEqual(built.calls.replaceState, ['/en/?id=a&']);
  const docker = loadApp({ pathname: '/docs/', hash: `#/flows/overview?${attack}&id=a` });
  assert.deepEqual(docker.calls.replaceState, ['/docs/#/flows/overview?&id=a']);
  docker.location.hash = `#/home?${attack}`; // changed by another window while the page loads
  let init;
  docker.window.$docsify.plugins[0]({
    init: (callback) => (init = callback),
    mounted: () => {},
    afterEach: () => {},
    doneEach: () => {},
  });
  init();
  assert.equal(docker.calls.replaceState.at(-1), '/docs/#/home?');
  assert.deepEqual(loadApp({ pathname: '/docs/', hash: '#/flows?id=steps=1' }).calls.replaceState, []);
});

test('a built page only keeps the search index of its language, and no expiry date without an index', () => {
  const stored = {};
  for (const namespace of ['attraccess-docs-de', 'attraccess-docs-en', 'attraccess-docs-pages-de']) {
    stored[`docsify.search.index/${namespace}`] = '{}';
    stored[`docsify.search.expires/${namespace}`] = '1';
  }
  const keys = (app) => Object.keys(app.storage).filter((key) => key.startsWith('docsify'));
  const own = ['docsify.search.index/attraccess-docs-pages-de', 'docsify.search.expires/attraccess-docs-pages-de'];
  assert.deepEqual(keys(loadApp({ pages: PAGES, pathname: '/de/', stored })), own);
  const { [own[0]]: _index, ...broken } = stored;
  assert.deepEqual(keys(loadApp({ pages: PAGES, pathname: '/de/', stored: broken })), []);
  assert.equal(keys(loadApp({ pathname: '/docs/', stored })).length, 6, 'the copy in the Docker image is not touched');
});

test('the reader keeps their place when Docsify replaces the built page, once', () => {
  const start = (search) => {
    const app = loadApp({ pages: PAGES, pathname: '/en/flows/overview', search });
    const scrolled = [];
    const hooks = {};
    app.window.scrollY = 900;
    app.window.scrollTo = ({ top }) => scrolled.push(top);
    app.window.$docsify.plugins[0]({
      init: (callback) => (hooks.init = callback),
      mounted: () => {},
      afterEach: () => {},
      doneEach: (callback) => (hooks.doneEach = callback),
    });
    hooks.init();
    hooks.doneEach();
    hooks.doneEach();
    return scrolled;
  };
  assert.deepEqual(start(''), [900]);
  assert.deepEqual(start('?id=nodes'), [], 'Docsify scrolls to the heading itself');
});

test('the language switcher leaves clicks that open a new tab to the browser', () => {
  const app = loadApp({ pages: PAGES, pathname: '/en/' });
  let prevented = 0;
  let stopped = 0;
  app.switcher.listeners.click({
    metaKey: true,
    preventDefault: () => (prevented += 1),
    stopPropagation: () => (stopped += 1),
    target: app.links[0],
  });
  app.runTimers();
  assert.deepEqual([prevented, stopped, app.calls.assign], [0, 1, []]);
});

test('the language switcher opens the counterpart of a built page, or the home page without one', () => {
  for (const [pathname, lang, target] of [
    ['/en/devices/mqtt/a', 'de', '/de/mqtt/a'],
    ['/de/mqtt/a', 'en', '/en/devices/mqtt/a'],
    ['/en/led-guide', 'de', '/de/'],
    ['/de/', 'en', '/en/'],
  ]) {
    const app = loadApp({ pages: PAGES, pathname });
    const link = app.links[lang === 'de' ? 0 : 1];
    assert.equal(link.attributes.href, target);
    let stopped = 0;
    app.switcher.listeners.click({ preventDefault: () => {}, stopPropagation: () => (stopped += 1), target: link });
    app.runTimers();
    assert.deepEqual(app.calls.assign, [target]);
    assert.equal(stopped, 1, 'Docsify must not open the link too');
    assert.equal(app.calls.reloads, 0);
  }
});

test('navigate loads built pages by URL', () => {
  const app = loadApp({ pages: PAGES, pathname: '/en/' });
  assert.deepEqual(app.api.navigate('de/flows/overview.md', 150), { reloading: true });
  assert.equal(app.storage['attraccess-docs-lang'], 'de');
  app.runTimers();
  app.api.navigate('en/home.md');
  app.runTimers();
  assert.deepEqual(app.calls.assign, ['/de/flows/overview', '/en/']);
});

test('title and canonical URL stay as built, and follow when Docsify opens another page', () => {
  const canonical = element({ href: 'https://docs.attraccess.com/en/' });
  const elements = { 'link[rel="canonical"]': canonical, '.markdown-section h1': { textContent: 'Flows ' } };
  const app = loadApp({ pages: PAGES, pathname: '/en/', elements });
  let doneEach;
  app.window.$docsify.plugins[0]({
    init: () => {},
    mounted: () => {},
    afterEach: () => {},
    doneEach: (callback) => (doneEach = callback),
  });
  document.title = 'Set by Docsify';
  doneEach();
  assert.deepEqual([document.title, canonical.attributes.href], ['Built title', 'https://docs.attraccess.com/en/']);
  app.location.pathname = '/en/flows/overview';
  doneEach();
  assert.equal(document.title, 'Flows | Attraccess Docs');
  assert.equal(canonical.attributes.href, 'https://docs.example/en/flows/overview');
  app.location.pathname = '/en/';
  doneEach();
  assert.deepEqual([document.title, canonical.attributes.href], ['Built title', 'https://docs.attraccess.com/en/']);
});

/** Opens the docs with a rendered Docsify menu and returns the parts of the page the menu code touches. */
function loadMenu({ phone }) {
  const classes = new Set();
  const documentListeners = {};
  let classChanged;
  const parts = { '.sidebar': element(), 'button.sidebar-toggle': element(), '.content': element() };
  parts.main = element();
  parts['.top-bar'] = element();
  parts['button.sidebar-toggle'].focus = () => (parts.focused = true);
  const app = loadApp({ phone, elements: parts });
  document.body = {
    classList: { contains: (name) => classes.has(name), remove: (name) => classes.delete(name) && classChanged() },
  };
  document.addEventListener = (type, listener) => (documentListeners[type] = listener);
  globalThis.MutationObserver = class {
    constructor(callback) {
      classChanged = callback;
    }
    observe() {}
  };
  app.window.$docsify.plugins[0]({
    init: () => {},
    mounted: (callback) => callback(),
    afterEach: () => {},
    doneEach: () => {},
  });
  const toggleMenu = () => {
    classes.add('close');
    classChanged();
  };
  // A click bubbles from the menu to the page around it unless the menu stops it.
  const tapInMenu = (isLink) => {
    let stopped = false;
    parts['.sidebar'].listeners.click({
      target: { closest: () => (isLink ? {} : null) },
      stopPropagation: () => (stopped = true),
    });
    if (!stopped) parts.main.listeners.click({});
  };
  return { parts, classes, documentListeners, toggleMenu, tapInMenu };
}

test('on phones a group title keeps the menu open, and a link, the page and Escape close it', () => {
  const { parts, classes, documentListeners, toggleMenu, tapInMenu } = loadMenu({ phone: true });
  const toggle = parts['button.sidebar-toggle'];
  assert.equal(toggle.attributes['aria-expanded'], 'false');
  toggleMenu();
  assert.equal(toggle.attributes['aria-expanded'], 'true');
  assert.equal(parts['.content'].inert, true);
  tapInMenu(false);
  assert.ok(classes.has('close'), 'a group title does not close the menu');
  tapInMenu(true);
  assert.ok(!classes.has('close'), 'a link closes the menu');
  assert.equal(toggle.attributes['aria-expanded'], 'false');
  assert.equal(parts['.content'].inert, false);
  toggleMenu();
  parts.main.listeners.click({});
  assert.ok(!classes.has('close'), 'a tap next to the menu closes it');
  toggleMenu();
  documentListeners.keydown({ key: 'Escape' });
  assert.ok(!classes.has('close'));
  assert.ok(parts.focused);
});

test('on wide screens clicks and Escape leave a hidden menu hidden', () => {
  const { parts, classes, documentListeners, toggleMenu, tapInMenu } = loadMenu({ phone: false });
  assert.equal(parts['button.sidebar-toggle'].attributes['aria-expanded'], 'true');
  toggleMenu();
  tapInMenu(true);
  documentListeners.keydown({ key: 'Escape' });
  assert.ok(classes.has('close'));
  assert.equal(parts['button.sidebar-toggle'].attributes['aria-expanded'], 'false');
  assert.equal(parts['.content'].inert, false);
});

test('headings opened by a link stop below the bar at the top of phones, as high as in the stylesheet', () => {
  const css = readFileSync(new URL('../../docs/assets/responsive.css', import.meta.url), 'utf8');
  const height = Number(/--top-bar-height: (\d+)px/.exec(css)[1]);
  assert.equal(loadApp({ phone: true }).window.$docsify.topMargin, height + 12);
  assert.equal(loadApp().window.$docsify.topMargin, 0);
});
