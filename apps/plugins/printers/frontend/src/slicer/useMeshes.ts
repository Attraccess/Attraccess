// The triangles of the project's models. Used by ProjectEditor.
import { useQueries } from '@tanstack/react-query';
import type { ProjectView } from '../../../shared/slicer/types';
import { readDisplayMesh, type DisplayMesh } from './scene/meshData';
import { fetchMesh } from './slicerApi';

export function useMeshes(project: ProjectView) {
  const results = useQueries({
    queries: project.meshes.map((mesh) => ({
      queryKey: ['printers', 'mesh', mesh.id],
      queryFn: async () => readDisplayMesh(await fetchMesh(project.printerId, project.id, mesh.id)),
      staleTime: Infinity,
    })),
  });
  const meshes = new Map<string, DisplayMesh>();
  results.forEach((result, index) => {
    if (result.data) meshes.set(project.meshes[index].id, result.data);
  });
  return { meshes, error: results.find((result) => result.error)?.error ?? null };
}
