import { getSupportedDeviceLanguage } from '@attraccess/shared';
import * as Handlebars from 'handlebars';
import { get } from 'lodash-es';
import { useCallback, useEffect, useState } from 'react';
import { create } from 'zustand';

// Compiled templates by escape mode and text. Translation texts are a fixed set, so the cache stays small; it
// spares every row of a large table recompiling the same texts on each render.
const compiledTemplates = new Map<string, (data?: Record<string, unknown>) => string>();

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
  '`': '&#x60;',
  '=': '&#x3D;',
};
const HTML_ESCAPE_PATTERN = /[&<>"'`=]/g;
const PLACEHOLDER_PATH = String.raw`[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*`;
// `{{{path}}}` (never escaped) or `{{path}}`, spaces allowed inside the braces.
const SIMPLE_PLACEHOLDER = new RegExp(
  String.raw`\{\{\{\s*(${PLACEHOLDER_PATH})\s*\}\}\}|\{\{\s*(${PLACEHOLDER_PATH})\s*\}\}`,
  'g',
);
const HANDLEBARS_KEYWORDS = new Set(['this', 'else', 'true', 'false', 'null', 'undefined']);
// Handlebars' built-in helpers: `{{log}}`, `{{if}}`, ... call the helper (printing nothing or throwing) instead of
// reading the value, so a placeholder starting with one of these names is left to Handlebars.
const HANDLEBARS_HELPERS = new Set([
  'helperMissing',
  'blockHelperMissing',
  'each',
  'if',
  'unless',
  'with',
  'log',
  'lookup',
]);

function readOwnPath(data: Record<string, unknown> | undefined, path: string[]): unknown {
  let current: unknown = data;
  for (const segment of path) {
    if (typeof current !== 'object' || current === null || !Object.hasOwn(current, segment)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

interface Placeholder {
  path: string[];
  /** `{{{path}}}`: inserted as it is, even when values are escaped. */
  raw: boolean;
}

/**
 * Splits a text without escaped braces into literal parts and plain placeholders, or returns undefined when it holds
 * any other Handlebars syntax: block helpers, comments, backslashes, whitespace control, keywords or built-in helper
 * names.
 */
function parsePlaceholders(translation: string): Array<string | Placeholder> | undefined {
  const parts: Array<string | Placeholder> = [];
  let last = 0;
  for (const match of translation.matchAll(SIMPLE_PLACEHOLDER)) {
    const path = (match[1] ?? match[2]).split('.');
    if (HANDLEBARS_KEYWORDS.has(path[0]) || HANDLEBARS_HELPERS.has(path[0])) {
      return undefined;
    }
    parts.push(translation.slice(last, match.index), { path, raw: match[1] !== undefined });
    last = match.index + match[0].length;
  }
  parts.push(translation.slice(last));
  const literals = parts.filter((part): part is string => typeof part === 'string');
  // Left-over brace pairs or a backslash mean other syntax (`{{#if}}`, `{{! comment }}`, `\\{{`); a single brace
  // right next to a placeholder (`{{{x}}`, `{{x}}}`) is one Handlebars reads differently.
  const isPlain = literals.every(
    (literal, index) =>
      !/\{\{|\}\}|\\/.test(literal) &&
      !(index < literals.length - 1 && literal.endsWith('{')) &&
      !(index > 0 && literal.startsWith('}')),
  );
  return isPlain ? parts : undefined;
}

/**
 * Where the literal text an escaped `\{{` starts at `start` (the `{{`, backslash already dropped) ends: like
 * Handlebars, at the next `{{`, `\{{` or `\\{{` after those two braces, or at the end of the text.
 */
function escapedTextEnd(translation: string, start: number): number {
  for (let index = start + 2; index < translation.length; index++) {
    if (['{{', '\\{{', '\\\\{{'].some((opener) => translation.startsWith(opener, index))) {
      return index;
    }
  }
  return translation.length;
}

/**
 * Splits a text into literal parts and plain placeholders, or returns undefined when it holds any other Handlebars
 * syntax (see parsePlaceholders). An escaped `\{{` is handled like Handlebars does: the backslash is dropped and the
 * text from the braces up to the next `{{` is literal, `}}` included, and never HTML-escaped. Only a single backslash
 * escapes; `\\{{` and any other backslash stay on Handlebars.
 */
function parseSimpleTemplate(translation: string): Array<string | Placeholder> | undefined {
  const parts: Array<string | Placeholder> = [];
  let position = 0;
  while (position < translation.length) {
    const escapeIndex = translation.indexOf('\\{{', position);
    const plain = parsePlaceholders(translation.slice(position, escapeIndex === -1 ? undefined : escapeIndex));
    if (!plain) {
      return undefined;
    }
    parts.push(...plain);
    if (escapeIndex === -1) {
      return parts;
    }
    const end = escapedTextEnd(translation, escapeIndex + 1);
    parts.push(translation.slice(escapeIndex + 1, end));
    position = end;
  }
  return parts;
}

/** Whether a translation is filled in without Handlebars, and so without `new Function` (see compileSimpleTemplate). */
export function isFilledWithoutHandlebars(translation: string): boolean {
  return parseSimpleTemplate(translation) !== undefined;
}

/**
 * A text that only holds plain `{{name}}` / `{{a.b}}` / `{{{raw}}}` placeholders (and no other Handlebars syntax) is
 * filled in without Handlebars. Handlebars compiles a text with `new Function`, which a Content-Security-Policy
 * without `unsafe-eval` blocks, and that left a host with such a policy (the license server's admin UI) blank. The
 * result is the same as Handlebars': a missing value is empty, other values are stringified, and escaping is
 * optional (never for `{{{raw}}}`). A single escaped `\{{` starts literal text, as in Handlebars. Anything richer
 * (block helpers, comments, `\\{{`) still goes through Handlebars.
 */
function compileSimpleTemplate(translation: string, noEscape: boolean) {
  const parts = parseSimpleTemplate(translation);
  if (!parts) {
    return undefined;
  }
  return (data?: Record<string, unknown>) =>
    parts
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        const value = readOwnPath(data, part.path);
        const text = value === undefined || value === null ? '' : String(value);
        return noEscape || part.raw ? text : text.replace(HTML_ESCAPE_PATTERN, (char) => HTML_ESCAPES[char]);
      })
      .join('');
}

function compileTemplate(translation: string, noEscape: boolean) {
  const cacheKey = `${noEscape ? 1 : 0}:${translation}`;
  let template = compiledTemplates.get(cacheKey);
  if (!template) {
    template = compileSimpleTemplate(translation, noEscape) ?? Handlebars.compile(translation, { noEscape });
    compiledTemplates.set(cacheKey, template);
  }
  return template;
}

// Pluralization helpers
interface PluralObject {
  one: string;
  many: string;
}

const isPluralObject = (value: unknown): value is PluralObject => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'one' in value &&
    'many' in value &&
    typeof (value as Record<string, unknown>).one === 'string' &&
    typeof (value as Record<string, unknown>).many === 'string'
  );
};

const resolvePlural = (value: PluralObject, count: number): string => {
  return count === 1 ? value.one : value.many;
};

function useTranslationDiagnostics(initialTranslations: { en: Record<string, unknown>; de: Record<string, unknown> }) {
  const nestedObjectToDotNotatedKeys = (obj: Record<string, unknown>): string[] => {
    const keys: string[] = [];

    const walk = (current: Record<string, unknown>, prefix: string) => {
      Object.entries(current).forEach(([key, value]) => {
        const path = prefix ? `${prefix}.${key}` : key;

        if (value !== null && typeof value === 'object' && !Array.isArray(value) && !isPluralObject(value)) {
          // Recurse into nested objects; arrays and plural objects are treated as leaves
          walk(value as Record<string, unknown>, path);
        } else {
          keys.push(path);
        }
      });
    };

    walk(obj, '');
    return keys;
  };

  // log missing translation keys when in development mode
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') {
      return;
    }

    const keyLangMap = new Map<string, Set<string>>();
    Object.entries(initialTranslations).forEach(([lang, translations]) => {
      const keys = nestedObjectToDotNotatedKeys(translations);
      keys.forEach((key) => {
        let keySet = keyLangMap.get(key);
        if (!keySet) {
          keySet = new Set();
          keyLangMap.set(key, keySet);
        }

        keySet.add(lang);
      });
    });

    const expectedLangs = Object.keys(initialTranslations);

    // log keys that are not in all languages together with the languages that are missing them
    keyLangMap.forEach((keySet, key) => {
      if (keySet.size === expectedLangs.length) {
        return;
      }

      const missingLangs = expectedLangs.filter((lang) => !keySet.has(lang));
      console.error('Missing i18n Translation Key:', key, 'in languages:', missingLangs);
    });
  }, [initialTranslations]);
}

export const I18N_LANGUAGE_STORAGE_KEY = 'language';
type TranslationRecord = Record<string, unknown>;

interface TranslationModules<T extends TranslationRecord = TranslationRecord> {
  en: T;
  de: T;
}

export type Language = keyof TranslationModules;

interface TranslationState {
  language: Language;
  /** A personal choice survives disabled browser storage; resolved fallbacks do not set it. */
  explicitLanguage: Language | undefined;
  setLanguage: (language: Language) => void;
}
/** Global language store: the host app and every plugin's useTranslations hook must follow the same active language. */
export const useTranslationState = create<TranslationState>((set) => ({
  language: 'en',
  explicitLanguage: undefined,
  setLanguage: (language) => {
    const supportedLanguage = language === 'de' ? 'de' : 'en';
    set({ language: supportedLanguage, explicitLanguage: supportedLanguage });
    try {
      globalThis.localStorage?.setItem(I18N_LANGUAGE_STORAGE_KEY, supportedLanguage);
    } catch {
      // Language switching must still work when browser storage is unavailable.
    }
  },
}));

export type TFunction = (key: string, data?: Record<string, unknown>) => string;
/** Retained translations stay reactive; literal API errors remain intact. */
export interface TranslationMessage {
  key: string;
  data?: Record<string, unknown>;
}
interface TranslationOptions {
  /**
   * HTML-escape interpolated values. Defaults to `false`: translations are rendered as React text (or other
   * plain text) and React escapes that itself, so `R&D <Lab>` shows as typed. Set `true` only when the result is
   * inserted as HTML, such as `dangerouslySetInnerHTML` or an HTML string handed to a third-party API; never put
   * unescaped `t()` output into an HTML sink. Code that parses the result as markup (tags, markdown, rich text)
   * counts as one too; `I18nTransComponent` handles its values itself.
   */
  escapeValues?: boolean;
}
interface TExistsOptions {
  succeedIfKeyIsObject?: boolean;
}
export type TExists = (key: string, options?: TExistsOptions) => boolean;

interface UseTranslationsResponse {
  t: TFunction;
  tMessage: (message: TranslationMessage | string) => string;
  tExists: TExists;
  language: Language;
  setLanguage: (language: Language) => void;
}

export function useTranslations(
  translations: TranslationModules,
  options: TranslationOptions = {},
): UseTranslationsResponse {
  const { language, setLanguage } = useTranslationState();

  // Keep a stable reference to the provided translations so callers
  // can safely pass inline objects without causing re-renders.
  const [initialTranslations] = useState(translations);

  const activeTranslations = initialTranslations[language];
  const fallbackTranslations = initialTranslations.en;

  const getTranslationRaw = useCallback(
    (key: string) => {
      const fallbackTranslation = get(fallbackTranslations, key);
      const translation = get(activeTranslations, key, fallbackTranslation);
      return translation;
    },
    [activeTranslations, fallbackTranslations],
  );

  const t = useCallback(
    (key: string, data?: Record<string, unknown>) => {
      const ABSOLUTE_FALLBACK_TRANSLATION = `!!! ${key} !!!`;
      let translation = getTranslationRaw(key);

      // Handle pluralization
      if (isPluralObject(translation) && data && typeof data.count === 'number') {
        translation = resolvePlural(translation, data.count);
      }

      if (translation === undefined || typeof translation !== 'string') {
        console.error(`Missing translation for key: ${key}`);
        return ABSOLUTE_FALLBACK_TRANSLATION;
      }

      const template = compileTemplate(translation, options.escapeValues !== true);
      return template(data);
    },
    [getTranslationRaw, options.escapeValues],
  );

  const tMessage = useCallback(
    (message: TranslationMessage | string) => (typeof message === 'string' ? message : t(message.key, message.data)),
    [t],
  );

  const tExists = useCallback(
    (key: string, options?: TExistsOptions) => {
      const translation = getTranslationRaw(key);
      return (
        translation !== undefined &&
        (typeof translation === 'string' ||
          isPluralObject(translation) ||
          (options?.succeedIfKeyIsObject && typeof translation === 'object'))
      );
    },
    [getTranslationRaw],
  ) as TExists;

  useTranslationDiagnostics(initialTranslations);

  return {
    t,
    tMessage,
    tExists,
    language,
    setLanguage,
  };
}

/** Explicit browser choices precede supported browser languages, then the system fallback. */
export function detectPreferredLanguage(): Language | undefined {
  const explicit = useTranslationState.getState().explicitLanguage;
  if (explicit) return explicit;
  for (const storage of ['localStorage', 'sessionStorage'] as const) {
    try {
      const stored = getSupportedDeviceLanguage(globalThis[storage]?.getItem(I18N_LANGUAGE_STORAGE_KEY));
      if (stored) return stored;
    } catch {
      // Each store can be unavailable independently; keep checking other preferences.
    }
  }
  for (const locale of navigator.languages ?? [navigator.language]) {
    const language = getSupportedDeviceLanguage(locale);
    if (language) return language;
  }
  return undefined;
}

export function detectLanguage(fallback: Language = 'en'): Language {
  return detectPreferredLanguage() ?? fallback;
}

export function detectAndSetLanguage() {
  // Detection is not a personal choice. Persist only explicit language selections,
  // so an unsupported browser can follow later system-default changes.
  useTranslationState.setState({ language: detectLanguage() });
}
