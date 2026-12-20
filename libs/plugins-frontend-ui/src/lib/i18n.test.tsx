import { act, cleanup, renderHook } from '@testing-library/react';
import * as Handlebars from 'handlebars';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  detectAndSetLanguage,
  detectLanguage,
  detectPreferredLanguage,
  isFilledWithoutHandlebars,
  useTranslations,
  useTranslationState,
} from './i18n';

beforeEach(() => {
  useTranslationState.setState({ language: 'en', explicitLanguage: undefined });
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  useTranslationState.setState({ language: 'en', explicitLanguage: undefined });
});
it('reports missing nested translation leaves without treating plural objects or arrays as branches', () => {
  vi.stubEnv('NODE_ENV', 'development');
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  renderHook(() =>
    useTranslations({
      en: { nested: { label: 'Only English' }, list: ['one'], nullable: null, count: { one: 'one', many: 'many' } },
      de: { count: { one: 'eins', many: 'viele' } },
    }),
  );
  expect(error).toHaveBeenCalledWith('Missing i18n Translation Key:', 'nested.label', 'in languages:', ['de']);
  expect(error).toHaveBeenCalledWith('Missing i18n Translation Key:', 'list', 'in languages:', ['de']);
  expect(error).toHaveBeenCalledWith('Missing i18n Translation Key:', 'nullable', 'in languages:', ['de']);
  expect(error).toHaveBeenCalledTimes(3);
});
it('switches language, falls back to English, and resolves plural values', async () => {
  const { result } = renderHook(() =>
    useTranslations({
      en: { greeting: 'Hello {{name}}', count: { one: 'One', many: '{{count}} items' } },
      de: { greeting: 'Hallo {{name}}' },
    }),
  );
  expect(result.current.t('greeting', { name: "Maker's" })).toBe("Hello Maker's");
  await act(async () => result.current.setLanguage('de'));
  expect(result.current.language).toBe('de');
  expect(result.current.t('greeting', { name: 'Maker' })).toBe('Hallo Maker');
  expect(result.current.t('count', { count: 2 })).toBe('2 items');
  expect(result.current.t('count', { count: 1 })).toBe('One');
  expect(result.current.tExists('count')).toBe(true);
  expect(localStorage.getItem('language')).toBe('de');
});

it('uses English for an unsupported detected locale so host and plugins can still translate', () => {
  vi.stubGlobal('navigator', { language: 'fr-FR' });
  vi.stubGlobal('sessionStorage', { getItem: () => null });
  detectAndSetLanguage();
  const { result } = renderHook(() => useTranslations({ en: { title: 'Devices' }, de: { title: 'Geräte' } }));
  expect(result.current.language).toBe('en');
  expect(result.current.t('title')).toBe('Devices');
});

const HTML_NAME = 'R&D <Lab> "Jappy\'s" `a=b`';
const ESCAPE_CATALOG = {
  en: { saved: 'Saved {{name}}', items: { one: 'One item in {{name}}', many: '{{count}} items in {{name}}' } },
  de: { saved: '{{name}} gespeichert', items: { one: 'Ein Teil in {{name}}', many: '{{count}} Teile in {{name}}' } },
};

it('inserts values verbatim by default, because React escapes text itself (ATT-1105)', () => {
  const { result } = renderHook(() => useTranslations(ESCAPE_CATALOG));
  expect(result.current.t('saved', { name: HTML_NAME })).toBe(`Saved ${HTML_NAME}`);
  expect(result.current.tMessage({ key: 'saved', data: { name: HTML_NAME } })).toBe(`Saved ${HTML_NAME}`);
  expect(result.current.t('items', { count: 1, name: HTML_NAME })).toBe(`One item in ${HTML_NAME}`);
  expect(result.current.t('items', { count: 3, name: HTML_NAME })).toBe(`3 items in ${HTML_NAME}`);
  expect(result.current.t('saved', { name: HTML_NAME })).not.toMatch(/&(amp|lt|gt|quot|#x27);/);
});

it("HTML-escapes values with Handlebars' standard escaping, quotes included, only when escapeValues is true", () => {
  const { result } = renderHook(() => useTranslations(ESCAPE_CATALOG, { escapeValues: true }));
  const escaped = 'R&amp;D &lt;Lab&gt; &quot;Jappy&#x27;s&quot; &#x60;a&#x3D;b&#x60;';
  expect(result.current.t('saved', { name: HTML_NAME })).toBe(`Saved ${escaped}`);
  expect(result.current.tMessage({ key: 'saved', data: { name: HTML_NAME } })).toBe(`Saved ${escaped}`);
  expect(result.current.t('items', { count: 3, name: HTML_NAME })).toBe(`3 items in ${escaped}`);
});

it('keeps accepting escapeValues: false from plugins built against the old default', () => {
  const { result } = renderHook(() => useTranslations(ESCAPE_CATALOG, { escapeValues: false }));
  expect(result.current.t('saved', { name: HTML_NAME })).toBe(`Saved ${HTML_NAME}`);
});

it('keeps the escaped and unescaped templates of one string apart', () => {
  const { result } = renderHook(() => ({
    plain: useTranslations(ESCAPE_CATALOG),
    html: useTranslations(ESCAPE_CATALOG, { escapeValues: true }),
  }));
  expect(result.current.html.t('saved', { name: '<b>' })).toBe('Saved &lt;b&gt;');
  expect(result.current.plain.t('saved', { name: '<b>' })).toBe('Saved <b>');
  // Ask the escaped hook again: the unescaped compile above must not have replaced its cached template.
  expect(result.current.html.t('saved', { name: '<b>' })).toBe('Saved &lt;b&gt;');
});

it('retranslates retained message descriptors and keeps literal server errors', () => {
  const message = { key: 'saved', data: { name: 'R&D <Workshop>' } };
  const { result } = renderHook(() => useTranslations(ESCAPE_CATALOG));
  expect(result.current.tMessage(message)).toBe('Saved R&D <Workshop>');
  act(() => result.current.setLanguage('de'));
  expect(result.current.tMessage(message)).toBe('R&D <Workshop> gespeichert');
  expect(result.current.tMessage('Literal server error')).toBe('Literal server error');
});

it('does not persist detected fallbacks, and honors supported browser and stored choices', () => {
  vi.stubGlobal('navigator', { language: 'fr', languages: ['fr'] });
  vi.stubGlobal('sessionStorage', { getItem: () => null });
  detectAndSetLanguage();
  expect(localStorage.getItem('language')).toBeNull();
  expect(detectLanguage('de')).toBe('de');
  vi.stubGlobal('navigator', { language: 'fr', languages: ['fr', 'en-GB'] });
  expect(detectLanguage('de')).toBe('en');
  localStorage.setItem('language', 'de');
  expect(detectLanguage('en')).toBe('de');
});

it('retains an explicit choice in memory when both browser stores are inaccessible', () => {
  vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US'] });
  const blocked = {
    getItem: () => {
      throw new Error('Storage unavailable');
    },
    setItem: () => {
      throw new Error('Storage unavailable');
    },
  };
  vi.stubGlobal('localStorage', blocked);
  vi.stubGlobal('sessionStorage', blocked);
  useTranslationState.getState().setLanguage('de');
  expect(detectLanguage('en')).toBe('de');
});

it.each(['getter', 'getItem'] as const)('uses the session language when the local storage %s throws', (failure) => {
  vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US'] });
  vi.stubGlobal('sessionStorage', { getItem: () => 'de' });
  const unavailable = () => {
    throw new Error('Storage unavailable');
  };
  if (failure === 'getter') vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(unavailable);
  else vi.stubGlobal('localStorage', { getItem: unavailable });

  expect(detectPreferredLanguage()).toBe('de');
  expect(detectLanguage('en')).toBe('de');
  detectAndSetLanguage();
  expect(useTranslationState.getState().language).toBe('de');
  expect(useTranslationState.getState().explicitLanguage).toBeUndefined();
});

it('keeps memory and local choices ahead of the session language', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => 'de' });
  localStorage.setItem('language', 'en');
  expect(detectPreferredLanguage()).toBe('en');
  useTranslationState.setState({ explicitLanguage: 'de' });
  expect(detectPreferredLanguage()).toBe('de');
});

const PLACEHOLDER_TEXTS: Array<[string, Record<string, unknown> | undefined]> = [
  ['No placeholders', undefined],
  ['Hello {{name}}!', { name: 'Ada' }],
  ['{{ spaced }} and {{nested.deep.value}}', { spaced: 'x', nested: { deep: { value: 7 } } }],
  ['{{missing}}|{{nested.absent}}|{{nullish}}', { nullish: null, nested: {} }],
  ['{{zero}} {{no}} {{list}}', { zero: 0, no: false, list: [1, 2] }],
  ['{{html}}', { html: `R&D <Lab> "q" 'a' \`b\` =c` }],
  ['{{toString}} {{constructor}}', {}],
  ['{{{raw}}} vs {{raw}} and {{{ spaced.raw }}}', { raw: '<b>&</b>', spaced: { raw: '"q"' } }],
  ['{ {{name}} } and a lone { or }', { name: 'Ada' }],
];

it.each([true, false])('fills plain placeholders like Handlebars (noEscape %s) without compiling code', (noEscape) => {
  const compile = vi.spyOn(Handlebars, 'compile');
  for (const [text, data] of PLACEHOLDER_TEXTS) {
    const { result } = renderHook(() => useTranslations({ en: { text }, de: { text } }, { escapeValues: !noEscape }));
    const expected = Handlebars.compile(text, { noEscape })(data);
    compile.mockClear();
    expect(result.current.t('text', data)).toBe(expected);
    expect(compile).not.toHaveBeenCalled();
  }
});
const ESCAPED_TEXTS: Array<[string, Record<string, unknown> | undefined]> = [
  // The texts the app ships with today.
  [
    'No \\{{t}} helper calls found in this template. Use \\{{t "key" "Default text"}} in the template body or subject to add translatable strings.',
    undefined,
  ],
  [
    'Handlebars template. Reference payload as \\{{path.to.field}} and existing variables as \\{{variables.flow.KEY}}, \\{{variables.resource.KEY}} or \\{{variables.global.KEY}}. Use \\{{json payload}} to serialize an object or array as JSON. Plain text without \\{{ }} is stored as-is.',
    undefined,
  ],
  [
    'Flow: only this flow sees the value (read it with \\{{variables.flow.KEY}}). Resource: only this resource sees the value. Global: shared across all resources.',
    undefined,
  ],
  [
    'Only for "The session of a user". A user id, or a template that resolves to one, such as \\{{user.id}}.',
    undefined,
  ],
  [
    'Keine \\{{t}}-Helfer-Aufrufe in dieser Vorlage gefunden. Verwenden Sie \\{{t "key" "Standardtext"}} im Vorlageninhalt oder Betreff, um übersetzbare Zeichenfolgen hinzuzufügen.',
    undefined,
  ],
  [
    'Handlebars-Vorlage. Nutzlast referenzieren mit \\{{path.to.field}}, vorhandene Variablen mit \\{{variables.flow.KEY}}, \\{{variables.resource.KEY}} oder \\{{variables.global.KEY}}. Mit \\{{json payload}} werden Objekte oder Arrays als JSON serialisiert. Reiner Text ohne \\{{ }} wird unverändert übernommen.',
    undefined,
  ],
  [
    'Flow: nur dieser Flow sieht den Wert (lesbar mit \\{{variables.flow.KEY}}). Ressource: nur diese Ressource sieht den Wert. Global: über alle Ressourcen geteilt.',
    undefined,
  ],
  [
    'Nur für „Die Sitzung eines Benutzers“. Eine Benutzer-ID oder ein Template, das eine ergibt, zum Beispiel \\{{user.id}}.',
    undefined,
  ],
  ['\\{{a}}', { a: 'A' }],
  // The literal text starts two characters after the backslash: these end it right after the escaped braces.
  ['\\{{{a}}', { a: 'A' }],
  ['\\{{{{a}}', { a: '<A>' }],
  ['\\{{\\{{a}}', { a: 'A' }],
  ['\\{{a}} {{b}}', { a: 'A', b: '<B>' }],
  ['x \\{{ }} y', undefined],
  ['\\{{a}} and }} and } stay text & <tags>', { a: 'A' }],
  ['Escaped \\{{a}} then {{name}} and {{{raw}}}', { a: 'A', name: '<Ada>', raw: '<b>' }],
  ['\\{{a}}\\{{b}} {{c}}', { c: 'C' }],
  ['{{name}}: \\{{', { name: 'N' }],
];

it.each([true, false])('fills escaped braces like Handlebars (noEscape %s) without compiling code', (noEscape) => {
  const compile = vi.spyOn(Handlebars, 'compile');
  for (const [text, data] of ESCAPED_TEXTS) {
    expect(isFilledWithoutHandlebars(text)).toBe(true);
    const { result } = renderHook(() => useTranslations({ en: { text }, de: { text } }, { escapeValues: !noEscape }));
    const expected = Handlebars.compile(text, { noEscape })(data);
    compile.mockClear();
    expect(result.current.t('text', data)).toBe(expected);
    expect(compile).not.toHaveBeenCalled();
  }
});

it('leaves a double backslash before braces to Handlebars', () => {
  expect(isFilledWithoutHandlebars('\\\\{{a}}')).toBe(false);
  expect(isFilledWithoutHandlebars('\\{{a}} \\\\{{b}}')).toBe(false);
  expect(isFilledWithoutHandlebars('a \\ b')).toBe(false);
});

it('keeps richer Handlebars syntax on Handlebars', () => {
  const texts = [
    '{{#if on}}yes{{else}}no{{/if}}',
    '{{{{raw}}}}x{{{{/raw}}}}',
    '{{~name~}} x',
    '{{! comment }}ok',
    '\\\\{{literal}}',
    '{{this}}',
    '{{some-var}}',
  ];
  for (const text of texts) {
    const { result } = renderHook(() => useTranslations({ en: { text }, de: { text } }));
    const data = { on: true, raw: '<b>', 'some-var': 'v' };
    expect(result.current.t('text', data)).toBe(Handlebars.compile(text, { noEscape: true })(data));
  }
});

it('leaves placeholders named after a built-in Handlebars helper to Handlebars', () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const data = { log: 'L', lookup: 'K', each: 'E', if: 'I', unless: 'U', with: 'W' };
  const helperTexts = [
    'a{{log}}b',
    'a{{{log}}}b',
    'a{{lookup}}b',
    'a{{each}}b',
    'a{{if}}b',
    'a{{unless}}b',
    'a{{with}}b',
    'a{{helperMissing}}b',
    'a{{blockHelperMissing}}b',
  ];
  for (const text of helperTexts) {
    expect(isFilledWithoutHandlebars(text)).toBe(false);
    const { result } = renderHook(() => useTranslations({ en: { text }, de: { text } }));
    const viaHandlebars = () => Handlebars.compile(text, { noEscape: true })(data);
    let expected: string | undefined;
    try {
      expected = viaHandlebars();
    } catch {
      expected = undefined;
    }
    // Printed nothing (`{{log}}`) or threw like Handlebars does; never the data itself.
    if (expected === undefined) expect(() => result.current.t('text', data)).toThrow();
    else expect(result.current.t('text', data)).toBe(expected);
  }
});

// Every en/de translation file of the core app, the libraries and the plugin frontends.
const TRANSLATION_MODULES = import.meta.glob<{ default: unknown }>(
  [
    '../../../../apps/frontend/src/**/{en,de}.json',
    '../../../../apps/frontend/src/**/*.{en,de}.json',
    '../../../*/src/**/{en,de}.json',
    '../../../*/src/**/*.{en,de}.json',
    '../../../../apps/plugins/*/frontend/**/{en,de}.json',
    '../../../../apps/plugins/*/frontend/**/*.{en,de}.json',
    '!**/node_modules/**',
    '!**/dist/**',
  ],
  { eager: true },
);

it('fills every translation of the app, the libraries and the plugins without Handlebars', () => {
  const texts: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string') texts.push(value);
    else if (value !== null && typeof value === 'object') Object.values(value).forEach(collect);
  };
  Object.values(TRANSLATION_MODULES).forEach((module) => collect(module.default));
  const paths = Object.keys(TRANSLATION_MODULES);
  expect(paths.length).toBeGreaterThan(10);
  // Each source is really read, so a glob that stops matching cannot let the test pass on nothing.
  // (Keys are relative to this file: this library's own files start with `./`.)
  for (const source of [/\/apps\/frontend\/src\//, /\/apps\/plugins\/\w[\w-]*\/frontend\//, /^\.\//]) {
    expect(paths.some((path) => source.test(path))).toBe(true);
  }
  expect(texts.filter((text) => !isFilledWithoutHandlebars(text))).toEqual([]);
});
