// The layers of a finished slice, kept while the project is open: looking at the model in between loads nothing again.
import { useQuery } from '@tanstack/react-query';
import { readLayerPath } from './scene/meshData';
import { hasWebGl, isWeakDevice } from './scene/webgl';
import { fetchToolpath } from './slicerApi';

/** Fetched once `isShown`. Another job takes the place of the one before, whose lines are dropped. */
export function useToolpath(printerId: number, projectId: number, jobId: number | null, isShown: boolean) {
  return useQuery({
    queryKey: ['printers', 'toolpath', jobId],
    queryFn: async () => readLayerPath(await fetchToolpath(printerId, projectId, jobId as number, isWeakDevice())),
    enabled: isShown && jobId !== null && hasWebGl(),
    staleTime: Infinity,
    gcTime: 0,
  });
}
