import { createTranslator } from '../i18n/translate';
import type { OperationalAlertParams } from './operational-alert.types';
import * as en from './operational-alert.en.json';
import * as de from './operational-alert.de.json';

const t = createTranslator({ en, de });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long a failure has lasted, in words of the language, for `{duration}` ("for 3 hours", "seit 3 Stunden"). */
export function formatAlertDuration(language: string | null | undefined, ms: number): string {
  if (ms < MINUTE) return t(language, 'duration.lessThanMinute');
  if (ms < HOUR) {
    const count = Math.floor(ms / MINUTE);
    return count === 1 ? t(language, 'duration.minute') : t(language, 'duration.minutes', { count });
  }
  if (ms < DAY) {
    const count = Math.floor(ms / HOUR);
    return count === 1 ? t(language, 'duration.hour') : t(language, 'duration.hours', { count });
  }
  const count = Math.floor(ms / DAY);
  return count === 1 ? t(language, 'duration.day') : t(language, 'duration.days', { count });
}

/** An alert text in the language; `{duration}` is how long the failure has lasted at `now`. */
export function renderAlertText(
  language: string | null | undefined,
  key: string,
  params: OperationalAlertParams,
  firstSeenAt: Date,
  now: Date,
): string {
  return t(language, key, {
    ...params,
    duration: formatAlertDuration(language, Math.max(0, now.getTime() - firstSeenAt.getTime())),
  });
}
