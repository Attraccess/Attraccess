// How much material a print used, and what the printer's counter says. Unknown is never 0.
import type { PrinterSnapshot, PrinterState } from '../drivers/contract';
import type { PrintResult, PrintRow } from '../storage';

export const ACTIVE_STATES: readonly PrinterState[] = ['preparing', 'printing', 'paused'];

export const isActive = (state: PrinterState | null): boolean => state !== null && ACTIVE_STATES.includes(state);

export const toMg = (grams: number | null | undefined): number | null =>
  grams === null || grams === undefined || !Number.isFinite(grams) || grams < 0 ? null : Math.round(grams * 1000);

/** The part of the file's material that is used at `progress`, from 0 to 1. */
function materialShare(progress: number, startProgress: number | null): number {
  const start = startProgress ?? 0;
  return Math.max(0, progress - start) / (100 - start);
}

/**
 * Material used so far: what the printer measured, else the file's weight times the share printed. Never less than
 * before.
 */
export function usedMaterial(
  print: Pick<PrintRow, 'usedMg' | 'measured' | 'fileMg' | 'startProgress'>,
  measuredGrams: number | null,
  progress: number | null,
): { usedMg: number | null; measured: boolean } {
  const measuredMg = toMg(measuredGrams);
  if (measuredMg !== null) return { usedMg: Math.max(measuredMg, print.usedMg ?? 0), measured: true };
  if (print.measured) return { usedMg: print.usedMg, measured: true };
  if (print.fileMg === null || progress === null) return { usedMg: print.usedMg, measured: false };
  const estimate = Math.round(print.fileMg * materialShare(progress, print.startProgress));
  return { usedMg: Math.max(estimate, print.usedMg ?? 0), measured: false };
}

/** How a print that is no longer running ended, as far as the printer says. */
export function resultOf(snapshot: PrinterSnapshot, progress: number): PrintResult {
  switch (snapshot.state) {
    case 'finished':
      return 'finished';
    case 'cancelled':
      return 'cancelled';
    case 'failed':
    case 'error':
      return 'failed';
    default:
      // The end was not seen: only a print that was at its end certainly finished.
      return progress >= 99 ? 'finished' : 'unknown';
  }
}

/** Whether the printer's job is the one of this print. */
export function sameJob(print: Pick<PrintRow, 'jobKey' | 'fileName' | 'progress'>, snapshot: PrinterSnapshot): boolean {
  const job = snapshot.job;
  if (!job) return true;
  if (job.id && print.jobKey) return job.id === print.jobKey;
  if (job.fileName !== print.fileName) return false;
  // The same file again after the end of the first run was missed: it starts over.
  return snapshot.progress === null || snapshot.progress >= print.progress - 10;
}
