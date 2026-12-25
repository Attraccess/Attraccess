// What a report changes in the record of a running print: progress, material, pauses and the time printed.
import type { PrinterSnapshot } from '../drivers/contract';
import type { PrintRow } from '../storage';
import { usedMaterial } from './material';

export const TICK_MS = 30_000;

/** Seconds printed since the last time they were counted. A long gap (Attraccess was down) counts only a little. */
function secondsSince(open: PrintRow, now: Date): number {
  if (!open.countedUntil || open.state !== 'printing') return 0;
  return Math.min(Math.floor((now.getTime() - open.countedUntil.getTime()) / 1000), (TICK_MS * 4) / 1000);
}

/** Small steps of progress-free material and seconds are not worth a write. */
function worthWriting(open: PrintRow, patch: ReturnType<typeof patchOf>, seconds: number): boolean {
  const printing = patch.countedUntil !== null;
  return (
    patch.progress !== open.progress ||
    patch.state !== open.state ||
    patch.measured !== open.measured ||
    Math.abs((patch.usedMg ?? -1000) - (open.usedMg ?? -1000)) >= 1000 ||
    (printing ? !open.countedUntil || seconds >= TICK_MS / 1000 : open.countedUntil !== null) ||
    patch.jobKey !== open.jobKey
  );
}

function patchOf(open: PrintRow, snapshot: PrinterSnapshot, now: Date, seconds: number) {
  const progress = Math.max(open.progress, snapshot.progress ?? 0);
  const material = usedMaterial(open, snapshot.measuredGrams, progress);
  return {
    progress,
    state: snapshot.state ?? open.state,
    usedMg: material.usedMg,
    measured: material.measured,
    pauses: open.pauses + (snapshot.state === 'paused' && open.state !== 'paused' ? 1 : 0),
    jobKey: open.jobKey ?? snapshot.job?.id ?? null,
    countedUntil: snapshot.state === 'printing' ? now : null,
    printingSeconds: open.printingSeconds + seconds,
  };
}

/** Null when nothing worth storing happened. */
export function progressPatch(open: PrintRow, snapshot: PrinterSnapshot, now: Date) {
  const seconds = secondsSince(open, now);
  const patch = patchOf(open, snapshot, now, seconds);
  if (!worthWriting(open, patch, seconds)) return null;
  return {
    patch,
    seconds,
    paused: patch.pauses > open.pauses,
    resumed: snapshot.state === 'printing' && open.state === 'paused',
  };
}
