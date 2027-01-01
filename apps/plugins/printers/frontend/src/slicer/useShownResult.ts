// The finished slice of what is shown, and its lines while they are looked at. Used by ProjectEditor.
import type { JobView, OutdatedReason, ProjectView } from '../../../shared/slicer/types';
import { useToolpath } from './useToolpath';

export function useShownResult(
  { id, printerId }: ProjectView,
  {
    job,
    current,
    previous,
    isElsewhere,
    isWanted,
  }: {
    job: JobView | null;
    /** The last slice, when it was made from what is shown. */
    current: JobView | null;
    /** The slice before a failed one, when that still is one of what is shown. */
    previous: JobView | null;
    /** The file was changed on another device. */
    isElsewhere: boolean;
    /** The person looks at the preview, not at the plate. */
    isWanted: boolean;
  },
) {
  const done = current?.state === 'done' ? current : previous;
  const result = done?.stats ? { job: done, stats: done.stats } : null;
  const isPreview = isWanted && !!result;
  const path = useToolpath(printerId, id, result?.job.id ?? null, isPreview);
  const isOutdated = job?.state === 'done' && !current && !isElsewhere;
  const outdated: OutdatedReason | null = isOutdated ? (job.outdatedReason ?? 'model') : null;
  return { result, fileId: result?.job.fileId ?? null, isPreview, path, outdated };
}
