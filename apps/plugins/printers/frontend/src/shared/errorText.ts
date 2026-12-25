import { PrintersApiError } from '../api';
import { localized } from './format';

/** The plugin's refusals carry both languages; other errors keep their own message. */
export function errorText(error: unknown, language: string): string {
  if (error instanceof PrintersApiError && error.text) return localized(error.text, language);
  return error instanceof Error ? error.message : String(error);
}
