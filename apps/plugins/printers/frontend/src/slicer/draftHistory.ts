// Taking changes of a file back and doing them again, since it was opened. Used by useDraft.
import { canonical } from '../../../shared/slicer/revision';
import type { PlateObject, SliceChoices } from '../../../shared/slicer/types';

interface Draft {
  objects: PlateObject[];
  choices: SliceChoices;
}

export interface DraftHistory {
  /** How the file was before each step, the last step at the end. */
  past: Draft[];
  /** What was taken back, the step to do again first at the end. */
  future: Draft[];
  /** The name of the last step, while more of the same may join it. */
  open: string | null;
}

export const NO_HISTORY: DraftHistory = { past: [], future: [], open: null };

const MAX_STEPS = 100;

/** Notes that `before` is about to change. A step of the same name as the last one belongs to it. */
export function record(history: DraftHistory, before: Draft, step?: string): DraftHistory {
  if (step !== undefined && step === history.open) return history;
  return { past: [...history.past, before].slice(-MAX_STEPS), future: [], open: step ?? null };
}

export const isSameDraft = (a: Draft, b: Draft): boolean => canonical(a) === canonical(b);

export function stepBack({ past, future }: DraftHistory, now: Draft) {
  // A drag that was given up left everything as it was: that is no step to anybody.
  let at = past.length - 1;
  while (at >= 0 && isSameDraft(past[at], now)) at -= 1;
  if (at < 0) return undefined;
  return { draft: past[at], history: { past: past.slice(0, at), future: [...future, now], open: null } };
}

export function stepForward({ past, future }: DraftHistory, now: Draft) {
  const draft = future.at(-1);
  return draft && { draft, history: { past: [...past, now], future: future.slice(0, -1), open: null } };
}

/** The models that a step back or forward may need again. */
export const meshesOf = ({ past, future }: DraftHistory): string[] => [
  ...new Set([...past, ...future].flatMap(({ objects }) => objects.map((object) => object.meshId))),
];
