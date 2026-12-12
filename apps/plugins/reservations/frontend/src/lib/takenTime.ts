import { ReservationsApiError } from '../api';
import type { TimeSpan } from './types';

/** The time somebody asked for is not free any more. */
export interface TakenTime {
  code: string;
  asked: TimeSpan;
  /** The nearest free time of the same length; null when there is none around. */
  nearest: TimeSpan | null;
}

const TAKEN_CODES = ['OVERLAP', 'OWN_OVERLAP', 'MAINTENANCE'];

/** Reads a refused booking or change; null when it failed for another reason. */
export function takenTimeOf(error: unknown, asked: TimeSpan): TakenTime | null {
  if (!(error instanceof ReservationsApiError) || !error.code || !TAKEN_CODES.includes(error.code)) return null;
  return { code: error.code, asked, nearest: error.nearestFree ?? null };
}
