// The last slice of a project, asked again while it waits or runs. Used by ProjectEditor.
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { JobView, ProjectView } from '../../../shared/slicer/types';
import { jobKey } from './projectCache';
import { fetchJob } from './slicerApi';
import type { Saved } from './useDraft';

const POLL_MS = 1500;

export const isQueued = (job: JobView | null | undefined): boolean =>
  job?.state === 'waiting' || job?.state === 'running';

export function useSliceJob(project: ProjectView, saved: Saved) {
  const client = useQueryClient();
  const key = jobKey(project.id);
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchJob(project.printerId, project.id),
    refetchInterval: (current) => (isQueued(current.state.data) ? POLL_MS : false),
  });
  const { refetch } = query;
  const job = query.data ?? null;
  const isOfSaved = job?.revision === saved.revision;
  const isForeign = !!job && !saved.own.has(job.revision);

  // Only the server knows whether the last slice still is one of what was saved since.
  const isBehind = !!job && !isOfSaved && !isForeign;
  useEffect(() => {
    if (isBehind) void refetch();
  }, [isBehind, saved.revision, refetch]);

  return {
    job,
    /** Whether the slice was made from what is saved. */
    isCurrent: isOfSaved && !job?.outdated,
    /** The project was changed elsewhere since this editor loaded or saved it. */
    isForeign,
    set: async (next: JobView) => {
      // An answer still on its way is about the slice before.
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<JobView | null>(key, next);
    },
    reload: () => refetch(),
  };
}
