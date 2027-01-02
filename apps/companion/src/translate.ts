import { app } from 'electron';
import {
  languageOf,
  translate,
  type Language,
  type TranslationKey,
  type TranslationValues,
} from './translations/translate';

/** Only valid once the app is ready: before that Electron does not know the locale. */
export function appLanguage(): Language {
  return languageOf(app.getLocale());
}

/** Texts of the main process: tray, menus, dialogs and the lock screen of further displays. */
export function t(key: TranslationKey, values?: TranslationValues): string {
  return translate(appLanguage(), key, values);
}
