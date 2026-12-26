// How much one person may keep, over all printers: uploaded files, models and the results of slicing.
import type { PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import type { MeshInfo } from '../../shared/slicer/types';
import { PrinterFailure, type FailureCode } from '../control/failure';
import type { PrinterStore } from '../printers/store';

/** Models and uploaded files; results do not count. */
export const MAX_FILES_PER_PERSON = 100;
/** All files of one person together, as a multiple of the upload limit. */
const MAX_TOTAL_UPLOADS = 10;

export interface Addition {
  /** Bytes that come on top. */
  bytes: number;
  /** Models and uploaded files that come on top. */
  items: number;
  /** Bytes that go away in the same step, e.g. of a result that is replaced. */
  freed?: number;
}

/** Refuses with `code` when the person has no room left for `addition`. */
export async function requireRoom(
  store: PrinterStore,
  userId: number,
  { bytes, items, freed = 0 }: Addition,
  { scope, code = 'too_many_files' }: { scope?: PluginTransactionScope; code?: FailureCode } = {},
): Promise<void> {
  const { maxUploadMb } = await store.settings(scope ? { scope } : undefined);
  const files = await store.tables.files.find({ where: { userId } }, { scope });
  const projects = await store.tables.sliceProjects.find({ where: { userId } }, { scope });
  const count = projects.length + files.filter((file) => file.projectId === null).length;
  const used =
    files.reduce((sum, file) => sum + file.sizeBytes, 0) +
    projects.reduce((sum, project) => sum + modelBytes(project.meshes as MeshInfo[]), 0);
  if (
    (items > 0 && count + items > MAX_FILES_PER_PERSON) ||
    used - freed + bytes > MAX_TOTAL_UPLOADS * maxUploadMb * 1024 * 1024
  )
    throw new PrinterFailure(code);
}

export const modelBytes = (meshes: readonly MeshInfo[]): number =>
  meshes.reduce((sum, mesh) => sum + (mesh.bytes ?? 0), 0);
