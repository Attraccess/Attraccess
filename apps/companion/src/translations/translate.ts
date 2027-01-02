import de from './de.json';
import en from './en.json';

export type Language = 'en' | 'de';
export type TranslationKey = keyof typeof en;
export type TranslationValues = Record<string, string | number>;

const TEXTS: Record<Language, Record<TranslationKey, string>> = { en, de };

/** The app follows the language of the PC: German for every `de*`, otherwise English. */
export function languageOf(locale: string): Language {
  return /^de\b/i.test(locale) ? 'de' : 'en';
}

export function translate(language: Language, key: TranslationKey, values: TranslationValues = {}): string {
  return TEXTS[language][key].replace(/{{(\w+)}}/g, (placeholder, name) => String(values[name] ?? placeholder));
}
