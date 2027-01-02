// How times, amounts and states read in the user's language.
import type { Localized, PrinterState } from '../api';

export const localized = (text: Localized | undefined, language: string): string =>
  (language === 'de' ? text?.de : undefined) ?? text?.en ?? '';

/** `1 h 05 min`, `48 min`; under a minute counts as one. */
export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** How long something took, which may be nothing or less than a minute. */
export const formatElapsed = (seconds: number): string =>
  seconds >= 60 ? formatDuration(seconds) : seconds > 0 ? '< 1 min' : '0 min';

export const formatGrams = (grams: number, language: string): string =>
  `${grams.toLocaleString(language, { maximumFractionDigits: grams < 10 ? 1 : 0 })} g`;

export const isRunning = (state: PrinterState | null): boolean =>
  state === 'printing' || state === 'paused' || state === 'preparing';

export const stateColor = (online: boolean, state: PrinterState | null) => {
  if (!online) return 'default' as const;
  if (state === 'error' || state === 'failed') return 'danger' as const;
  if (state === 'paused' || state === 'cancelled') return 'warning' as const;
  if (state === 'printing' || state === 'preparing') return 'accent' as const;
  return 'success' as const;
};
