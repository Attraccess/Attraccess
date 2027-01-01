// The triangles of the models on the plate. Used by ProjectEditor.
import { useQueries } from '@tanstack/react-query';
import type { PlateObject, ProjectView } from '../../../shared/slicer/types';
import { readDisplayMesh, type DisplayMesh } from './scene/meshData';
import { fetchMesh } from './slicerApi';

export function useMeshes({ id: projectId }: Pick<ProjectView, 'id'>, objects: Pick<PlateObject, 'meshId'>[]) {
  const ids = [...new Set(objects.map((object) => object.meshId))];
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['printers', 'mesh', id],
      queryFn: async () => readDisplayMesh(await fetchMesh(projectId, id)),
      staleTime: Infinity,
    })),
  });
  const meshes = new Map<string, DisplayMesh>();
  results.forEach((result, index) => {
    if (result.data) meshes.set(ids[index], result.data);
  });
  return {
    meshes,
    isLoading: results.some((result) => result.isLoading),
    error: results.find((result) => result.error)?.error ?? null,
    /** Loads again what could not be loaded. */
    retry: () => results.forEach((result) => result.isError && void result.refetch()),
  };
}
