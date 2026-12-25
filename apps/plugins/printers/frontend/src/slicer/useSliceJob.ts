// The last slice of a project, asked again while it waits or runs. Used by ProjectEditor.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { JobView, ProjectView } from '../../../shared/slicer/types';
import { fetchJob } from './slicerApi';

const POLL_MS = 1500;

export const isQueued = (job: JobView | null | undefined): boolean =>
  job?.state === 'waiting' || job?.state === 'running';

export function useSliceJob(project: ProjectView) {
  const client = useQueryClient();
  const key = ['printers', 'slice-job', project.id];
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchJob(project.printerId, project.id),
    refetchInterval: (current) => (isQueued(current.state.data) ? POLL_MS : false),
  });
  return {
    job: query.data ?? null,
    set: (job: JobView) => client.setQueryData(key, job),
    reload: () => query.refetch(),
  };
}
