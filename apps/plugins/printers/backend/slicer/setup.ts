// The slicing settings a manager sends, reduced to their known fields or refused.
import { MAX_FILAMENTS_OFFERED, MAX_NOZZLES } from '../../shared/slicer/limits';
import { PLATE_TYPES } from '../../shared/slicer/options';
import { profileKey, QUALITIES, type ProfileRef, type SlicingSetup } from '../../shared/slicer/types';
import { PrinterFailure } from '../control/failure';

function refOf(value: unknown): ProfileRef {
  const ref = value as ProfileRef | null;
  if (ref?.source === 'imported' && Number.isInteger(ref.id)) return { source: 'imported', id: ref.id };
  if (ref?.source === 'builtin' && typeof ref.vendor === 'string' && typeof ref.name === 'string')
    return { source: 'builtin', vendor: ref.vendor, name: ref.name };
  throw new PrinterFailure('invalid_project');
}

const isListOf = <T>(value: unknown, max: number, is: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= max &&
  value.every(is) &&
  new Set(value).size === value.length;

const isKey = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 300;
const isPlate = (value: unknown): value is (typeof PLATE_TYPES)[number] =>
  (PLATE_TYPES as readonly unknown[]).includes(value);

export function checkedSetup(setup: SlicingSetup): SlicingSetup {
  const invalid = () => new PrinterFailure('invalid_project');
  const given: unknown = setup?.nozzles;
  if (!Array.isArray(given) || given.length > MAX_NOZZLES) throw invalid();
  const nozzles = (given as SlicingSetup['nozzles']).map((nozzle) => {
    const [fine, standard, fast] = QUALITIES.map((quality) => refOf(nozzle?.processes?.[quality]));
    return { machine: refOf(nozzle?.machine), processes: { fine, standard, fast } };
  });
  const keys = nozzles.map(({ machine }) => profileKey(machine));
  const { nozzle, plates, plate, filaments } = setup;
  if (
    new Set(keys).size !== keys.length ||
    !keys.includes(nozzle) ||
    !isListOf(plates, PLATE_TYPES.length, isPlate) ||
    !plates.includes(plate) ||
    (filaments !== null && !isListOf(filaments, MAX_FILAMENTS_OFFERED, isKey))
  )
    throw invalid();
  return { nozzles, nozzle, plates: [...plates], plate, filaments: filaments && [...filaments] };
}
