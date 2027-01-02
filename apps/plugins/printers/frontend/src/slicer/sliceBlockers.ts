// Why the plate cannot be sliced, for the notes above the main action.
import type { JobView, SlicerContext } from '../../../shared/slicer/types';
import { localized } from '../shared/format';

/** What the notes say: the last slice's failure, what is wrong on the plate and why the last request was refused. */
export function sliceProblems(
  current: JobView | null,
  obstacles: string[],
  error: string | null,
  language: string,
): string[] {
  const failed = current?.state === 'failed' ? localized(current.error ?? undefined, language) : null;
  return [...new Set([failed, ...obstacles, error].filter((text): text is string => !!text))];
}

export function isSliceBlocked(plate: {
  context: SlicerContext;
  obstacles: string[];
  objectCount: number;
  meshCount: number;
  /** A model is on its way or still loading, or the printer is being changed. */
  isBusy: boolean;
}): boolean {
  const { context, obstacles, objectCount, meshCount, isBusy } = plate;
  if (!context.available || context.profileMissing || isBusy) return true;
  return obstacles.length > 0 || objectCount === 0 || meshCount === 0;
}
