// The last slice of a project, asked again while it waits or runs. Used by ProjectEditor.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { JobView, ProjectView } from '../../../shared/slicer/types';
import { jobKey } from './projectCache';
import { fetchJob } from './slicerApi';

const POLL_MS = 1500;

export const isQueued = (job: JobView | null | undefined): boolean =>
  job?.state === 'waiting' || job?.state === 'running';

interface Answer {
  job: JobView | null;
  /** The draft the server compared the slice with (`JobView.outdated`); null when it did not have all of it. */
  comparedWith: string | null;
}

/** `stored` tells the draft as the server has it, see `useDraft`. */
export function useSliceJob(project: ProjectView, stored: () => string | null) {
  const client = useQueryClient();
  const key = jobKey(project.id);
  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Answer> => {
      const before = stored();
      const job = await fetchJob(project.printerId, project.id);
      return { job, comparedWith: before === stored() ? before : null };
    },
    refetchInterval: (current) => (isQueued(current.state.data?.job) ? POLL_MS : false),
  });
  const { job, comparedWith } = query.data ?? { job: null, comparedWith: null };
  return {
    job,
    /** Whether the slice was made from this draft. */
    isOf: (draft: unknown) => !!job && !job.outdated && comparedWith === JSON.stringify(draft),
    set: (next: JobView) => client.setQueryData<Answer>(key, { job: next, comparedWith: null }),
    reload: () => query.refetch(),
  };
}
