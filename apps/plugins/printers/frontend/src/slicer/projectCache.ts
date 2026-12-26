// What the slicer pages keep of an open project between its views, and which saves are still under way.
import type { QueryClient } from '@tanstack/react-query';
import type { ProjectView } from '../../../shared/slicer/types';

export const projectKey = (printerId: number, projectId: number) =>
  ['printers', 'project', printerId, projectId] as const;
export const jobKey = (projectId: number) => ['printers', 'slice-job', projectId] as const;

/** Takes over a newer state while the project is open: an editor mounted again must not start from an older plate. */
export function keepProject(
  client: QueryClient,
  newer: Pick<ProjectView, 'printerId' | 'id'> & Partial<ProjectView>,
): void {
  client.setQueryData<ProjectView>(projectKey(newer.printerId, newer.id), (old) => old && { ...old, ...newer });
}

const saves = new Map<number, Promise<unknown>>();

export function trackSave(projectId: number, save: Promise<unknown>): void {
  const done = save
    .catch(() => undefined)
    .then(() => {
      if (saves.get(projectId) === done) saves.delete(projectId);
    });
  saves.set(projectId, done);
}

/** Resolves when nothing is being saved: a project opened again right after it was left would be read too early. */
export const savesDone = (projectId: number): Promise<unknown> => saves.get(projectId) ?? Promise.resolve();
