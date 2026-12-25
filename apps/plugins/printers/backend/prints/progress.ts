// What a report changes in the record of a running print: progress, material, pauses and the time printed.
import type { PrinterSnapshot } from '../drivers/contract';
import type { PrintRow } from '../storage';
import { usedMaterial } from './material';

export const TICK_MS = 30_000;

/** A longer gap (Attraccess was down) counts only this much. */
const MAX_GAP_SECONDS = (TICK_MS * 4) / 1000;

/** So long after the last count another API instance, which had contact all the time, may still count it. */
const OTHERS_MS = 2 * TICK_MS;
/** A print that printed less than this may still be in its start routine: it heats and levels in several steps. */
const BEGUN_SECONDS = 60;

/**
 * Whole seconds printed since the last time they were counted, and the time up to which they count. Time before
 * `contactSince`, when this instance heard the printer again, is not known to it. `goesOn`: there will be a next count.
 */
export function printedSince(
  open: PrintRow,
  now: Date,
  contactSince: Date,
  goesOn: boolean,
): { seconds: number; until: Date } {
  if (!open.countedUntil || open.state !== 'printing') return { seconds: 0, until: now };
  const counted = open.countedUntil.getTime();
  const missed = contactSince.getTime() > counted;
  if (missed && goesOn && now.getTime() - counted < OTHERS_MS) return { seconds: 0, until: open.countedUntil };
  const from = Math.max(counted, contactSince.getTime());
  const seconds = Math.max(0, Math.floor((now.getTime() - from) / 1000));
  if (seconds > MAX_GAP_SECONDS) return { seconds: MAX_GAP_SECONDS, until: now };
  // The rest of a second counts the next time.
  return { seconds, until: new Date(from + seconds * 1000) };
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

/**
 * The percentage at which a print left its start routine, up to which no material was used. Also when it was stopped or
 * paused in there; a print that goes back to it before it has printed much leaves it once more.
 */
export function startProgressOf(open: PrintRow, snapshot: PrinterSnapshot, progress: number): number | null {
  const left = open.state === 'preparing' && snapshot.state !== 'preparing' && snapshot.state !== 'finished';
  if (!left || !snapshot.progressIncludesStart || open.printingSeconds >= BEGUN_SECONDS) return open.startProgress;
  // A percentage this high is still the job before.
  return snapshot.state === 'printing' && progress >= 90 ? null : progress;
}

function patchOf(open: PrintRow, snapshot: PrinterSnapshot, now: Date, contactSince: Date) {
  const { seconds, until } = printedSince(open, now, contactSince, snapshot.state === 'printing');
  const progress = Math.max(open.progress, snapshot.progress ?? 0);
  const startProgress = startProgressOf(open, snapshot, progress);
  const material = usedMaterial({ ...open, startProgress }, snapshot.measuredGrams, progress);
  return {
    progress,
    startProgress,
    state: snapshot.state ?? open.state,
    usedMg: material.usedMg,
    measured: material.measured,
    pauses: open.pauses + (snapshot.state === 'paused' && open.state !== 'paused' ? 1 : 0),
    jobKey: open.jobKey ?? snapshot.job?.id ?? null,
    countedUntil: snapshot.state === 'printing' ? until : null,
    printingSeconds: open.printingSeconds + seconds,
  };
}

/** Null when nothing worth storing happened. */
export function progressPatch(open: PrintRow, snapshot: PrinterSnapshot, now: Date, contactSince: Date) {
  const patch = patchOf(open, snapshot, now, contactSince);
  const seconds = patch.printingSeconds - open.printingSeconds;
  if (!worthWriting(open, patch, seconds)) return null;
  return {
    patch,
    seconds,
    paused: patch.pauses > open.pauses,
  };
}
