// A chosen file is a model to slice or sliced already, which for a `.3mf` only the server can tell. Used by both buttons
// that upload.
import { PrintersApiError } from '../api';
import { isModelFile } from '../slicer/slicerApi';

/** Refusals that say nothing about a `.3mf` that is sliced already: models have limits of their own. */
const MODEL_LIMITS = ['too_many_files', 'model_too_large'];

export const codeOf = (failure: unknown) => (failure instanceof PrintersApiError ? failure.code : undefined);

export async function sendModel(
  file: File,
  {
    slice,
    keep,
    sliced,
    takes3mf,
  }: {
    /** Takes the file as a model. */
    slice: (file: File) => Promise<unknown>;
    /** Takes the file as one that is sliced. */
    keep: (file: File) => Promise<unknown>;
    /** The refusals of a model that say it is sliced already. */
    sliced: string[];
    /** A printer takes sliced `.3mf` files. */
    takes3mf: boolean;
  },
): Promise<void> {
  const name = file.name.toLowerCase();
  if (!isModelFile(name) || name.endsWith('.gcode.3mf')) return void (await keep(file));
  try {
    await slice(file);
  } catch (failure) {
    const code = codeOf(failure) ?? '';
    if (sliced.includes(code)) return void (await keep(file));
    if (!takes3mf || !name.endsWith('.3mf') || !MODEL_LIMITS.includes(code)) throw failure;
    await keep(file).catch((other) => {
      throw codeOf(other) === 'file_not_sliced' ? failure : other;
    });
  }
}
