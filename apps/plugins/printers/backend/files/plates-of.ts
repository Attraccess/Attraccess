import type { FileRow } from '../storage';
import type { SlicedPlate } from './sliced-file';

export type StoredPlate = Omit<SlicedPlate, 'preview'> & { hasPreview: boolean };

/** The plates of a stored file. */
export const platesOf = (file: Pick<FileRow, 'plates'>): StoredPlate[] =>
  Array.isArray(file.plates) ? (file.plates as StoredPlate[]) : [];
