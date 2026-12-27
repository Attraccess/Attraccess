// What the slicer pages keep of an open file between its views, and which saves are still under way.
import type { QueryClient } from '@tanstack/react-query';
import type { ProjectView } from '../../../shared/slicer/types';

export const projectKey = (fileId: number, printerId: number) => ['printers', 'project', fileId, printerId] as const;
export const jobKey = (fileId: number, printerId: number) => ['printers', 'slice-job', fileId, printerId] as const;
export const libraryKey = ['printers', 'library'] as const;
/** Not `printers/overview`: under that the resource list and the widget keep the running prints, another answer. */
export const slicerOverviewKey = ['printers', 'slicer-overview'] as const;
export const standingsKey = (fileId: number) => ['printers', 'standings', fileId] as const;

/** How soon to look again for a slicer or a printer that is away. */
export const AWAY_MS = 15_000;

/** Takes over a newer state while the file is open: an editor mounted again must not start from an older plate. */
export function keepProject(
  client: QueryClient,
  newer: Pick<ProjectView, 'printerId' | 'id'> & Partial<ProjectView>,
): void {
  client.setQueryData<ProjectView>(projectKey(newer.id, newer.printerId), (old) => old && { ...old, ...newer });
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
