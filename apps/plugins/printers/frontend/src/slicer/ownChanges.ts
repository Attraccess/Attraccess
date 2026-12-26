// Requests without an answer: the server may have done them all the same. Tells whether what it has is what this editor
// sent itself. Used by useDraft and useSlicing.
import { cleanName } from '../../../shared/slicer/names';
import { isCurrent, revisionOf } from '../../../shared/slicer/revision';
import type { PlateObject, ProjectView } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';

/** A refusal stays one however often it is asked; no answer or a fault of the server may pass. */
export const mayPass = (failure: unknown) => !(failure instanceof PrintersApiError) || failure.status >= 500;

/** Whether a model can have come from this file. A 3MF names its objects itself. */
const isFrom = (name: string | undefined, file: string) =>
  file.toLowerCase().endsWith('.3mf') || name === (cleanName(file.replace(/\.[^.]*$/, '')) || 'model');

/**
 * The objects the server has beyond the editor's own, when all else is what the editor sent: one of `revisions`, with
 * new models only from `files` it uploaded. Null: somebody else changed the file.
 */
export function ownAdditions(
  view: ProjectView,
  { revisions, meshIds, files }: { revisions: string[]; meshIds: ReadonlySet<string>; files: readonly string[] },
): PlateObject[] | null {
  const known = view.objects.filter((object) => meshIds.has(object.meshId));
  const added = view.objects.filter((object) => !meshIds.has(object.meshId));
  const nameOf = ({ meshId }: PlateObject) => view.meshes.find((mesh) => mesh.id === meshId)?.name;
  if (!added.every((object) => files.some((file) => isFrom(nameOf(object), file)))) return null;
  const revision = added.length > 0 ? revisionOf(known, view.choices) : view.revision;
  return isCurrent(revision, view.isNew, revisions) ? added : null;
}
