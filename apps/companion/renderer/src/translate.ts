import {
  languageOf,
  translate,
  type Language,
  type TranslationKey,
  type TranslationValues,
} from '../../src/translations/translate';

/** The main process opens the window with the language of the PC. */
export function windowLanguage(): Language {
  return languageOf(new URLSearchParams(window.location.search).get('lang') ?? navigator.language);
}

export function t(key: TranslationKey, values?: TranslationValues): string {
  return translate(windowLanguage(), key, values);
}
