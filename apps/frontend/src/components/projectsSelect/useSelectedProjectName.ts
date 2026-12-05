import { useFindOneProject } from '@attraccess/react-query-client';
import type { ProjectOption } from './ProjectOption';

/**
 * The name of the selected project, also when it is not among the loaded options (a later page, filtered out by the
 * search, or archived). Takes the first of the `known` projects with its id, in the order given, then asks the
 * server. A project the viewer may not read (an admin looking at somebody else's session) yields `undefined` without
 * any error notice.
 */
export function useSelectedProjectName(
  projectId: number | undefined,
  known: ReadonlyArray<ProjectOption | null | undefined>,
): string | undefined {
  const localName = projectId === undefined ? undefined : known.find((project) => project?.id === projectId)?.name;

  const lookup = useFindOneProject({ path: { id: projectId ?? 0 } }, undefined, {
    enabled: projectId !== undefined && localName === undefined,
    retry: false,
  });

  if (projectId === undefined) return undefined;
  return localName ?? (lookup.isError ? undefined : lookup.data?.name);
}
