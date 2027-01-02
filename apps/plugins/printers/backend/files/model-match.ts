// Whether a file was sliced for another printer than the one it shall run on, as far as both say their model.
const normalise = (model: string): string =>
  model
    .toLowerCase()
    .replace(/bambu\s*lab|original|prusa|\bprinter\b/g, '')
    .replace(/0\.\d+\s*nozzle/g, '')
    .replace(/[^a-z0-9]/g, '');

/** True only when both models are known and differ. `A1` and `A1 mini`, `MK3` and `MK3S` are different printers. */
export function isOtherModel(fileModel: string | null, printerModel: string | null): boolean {
  if (!fileModel || !printerModel) return false;
  const a = normalise(fileModel);
  const b = normalise(printerModel);
  return a !== '' && b !== '' && a !== b;
}
