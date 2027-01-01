import { useTranslationState, type Language } from '@attraccess/plugins-frontend-ui';
import type { ApiError } from '@attraccess/react-query-client';

/** Seconds to wait before retrying (a 429's `body.retryAfterSeconds`), or '' so a "{{retryAfterSeconds}}" placeholder renders empty. */
export function getRetryAfterSeconds(error: ApiError | Error): number | '' {
  const seconds = Number(((error as ApiError).body as { retryAfterSeconds?: unknown } | undefined)?.retryAfterSeconds);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : '';
}

const WAIT_TEXTS = {
  de: { second: ['Sekunde', 'Sekunden'], minute: ['Minute', 'Minuten'], unknown: 'einen Moment' },
  en: { second: ['second', 'seconds'], minute: ['minute', 'minutes'], unknown: 'a moment' },
};

/**
 * The `{{wait}}` of a rate-limit text: seconds below a minute, from then on minutes, rounded up; "a moment" without a
 * usable value.
 */
export function formatRetryWait(
  seconds: unknown,
  language: Language = useTranslationState.getState().language,
): string {
  const texts = WAIT_TEXTS[language];
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return texts.unknown;
  const inMinutes = value >= 60;
  const count = Math.ceil(inMinutes ? value / 60 : value);
  return `${count} ${texts[inMinutes ? 'minute' : 'second'][count === 1 ? 0 : 1]}`;
}
