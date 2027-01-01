// Bambu Lab's list of error texts, as its software downloads it. The request names a language and nothing else: no
// code, no serial number, nothing about the installation.
import { readLimited } from '../shared/http';
import { asObject } from '../shared/values';

export const ERROR_LANGUAGES = ['en', 'de'] as const;
export type ErrorLanguage = (typeof ERROR_LANGUAGES)[number];

/** Text by number: 8 digits for print errors and refusals, 16 for messages of the health management system. */
export type ErrorList = Record<string, string>;

const URL_OF_LIST = 'https://e.bambulab.com/query.php';
const TIMEOUT_MS = 20_000;
/** About 400 KB at the moment. */
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 20_000;
const MAX_TEXT = 600;

export async function downloadErrorList(language: ErrorLanguage): Promise<unknown> {
  const response = await fetch(`${URL_OF_LIST}?lang=${language}`, {
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return JSON.parse((await readLimited(response, MAX_BYTES)).toString('utf8'));
}

/** Cut first: the time the patterns take grows with the square of the length. */
const plain = (text: string): string =>
  text
    .slice(0, 4 * MAX_TEXT)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);

/** The entries that look as they should; null when the answer is something else. */
export function readErrorList(answer: unknown, language: ErrorLanguage): ErrorList | null {
  const data = asObject(asObject(answer)?.['data']);
  const list: ErrorList = {};
  for (const kind of ['device_error', 'device_hms']) {
    const entries = asObject(data?.[kind])?.[language];
    if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) return null;
    for (const item of entries) {
      const entry = asObject(item);
      const code = entry?.['ecode'];
      const text = entry?.['intro'];
      if (typeof code !== 'string' || typeof text !== 'string') continue;
      if (!/^([0-9a-f]{8}|[0-9a-f]{16})$/i.test(code)) continue;
      const shown = plain(text);
      if (shown) list[code.toUpperCase()] = shown;
    }
  }
  return Object.keys(list).length ? list : null;
}
