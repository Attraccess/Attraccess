// The last slice of a project, asked again while it waits or runs. Used by useSlicing.
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { JobView, ProjectView } from '../../../shared/slicer/types';
import { jobKey } from './projectCache';
import { fetchJob } from './slicerApi';
import type { Saved } from './useDraft';

const POLL_MS = 1500;

export const isQueued = (job: JobView | null | undefined): boolean =>
  job?.state === 'waiting' || job?.state === 'running';

interface Answer {
  job: JobView | null;
  /** The revision this editor had saved when it asked. */
  asked: string;
}

export function useSliceJob(project: ProjectView, saved: Saved) {
  const client = useQueryClient();
  const key = jobKey(project.id, project.printerId);
  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Answer> => ({
      job: await fetchJob(project.id, project.printerId),
      asked: saved.revision,
    }),
    refetchInterval: (current) => (isQueued(current.state.data?.job) ? POLL_MS : false),
  });
  const { refetch } = query;
  const job = query.data?.job ?? null;
  const isOfSaved = job?.revision === saved.revision;
  const isAnswered = query.data?.asked === saved.revision;

  // Saved since it was asked: only the server knows whether the last slice still is one of the project.
  const isBehind = !!job && !isOfSaved && !isAnswered;
  useEffect(() => {
    if (isBehind) void refetch();
  }, [isBehind, saved.revision, refetch]);

  return {
    job,
    /** Whether the slice was made from what is saved. */
    isOfPlate: isOfSaved && !job?.outdated,
    /** The project was changed elsewhere since this editor loaded or saved it. */
    isForeign: !!job && !isOfSaved && isAnswered,
    /** Takes over a slice of the revision `asked`. */
    set: async (next: JobView, asked: string) => {
      // An answer still on its way is about the slice before.
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<Answer>(key, { job: next, asked });
    },
    reload: () => refetch(),
  };
}
