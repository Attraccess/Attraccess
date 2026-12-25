import { PrintersApiError } from '../api';
import de from '../de.json';
import en from '../en.json';
import { localized } from './format';

/** What `fetch` throws without an answer, in Chromium, Firefox and Safari. */
const NO_ANSWER = /failed to fetch|networkerror|network error|load failed/i;

/** The plugin's refusals carry both languages; a request without an answer is explained; others keep their message. */
export function errorText(error: unknown, language: string): string {
  if (error instanceof PrintersApiError && error.text) return localized(error.text, language);
  if (error instanceof TypeError && NO_ANSWER.test(error.message))
    return (language === 'de' ? de : en).common.networkError;
  return error instanceof Error ? error.message : String(error);
}
