// The normalizer every manifest value gets unless the catalogue binds a special one: it reads the wire value by the
// value's type and its converter (`shared/profiles/converters.ts`), checks the shown value against the constraints,
// and says why a value is unknown. A value not reported yet is unknown, never 0.
import { CONVERTERS, type Converter, type Unit, type ValueDefinition } from '../../../shared/profiles';
import { known, reported, toInteger, unknown, type Normalized, type ReadingOf, type ValueNormalizer } from './values';

const finite = (raw: unknown): number | null => {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const integer = toInteger(raw);
  return integer === null ? null : Number(integer);
};

function inRange(definition: ValueDefinition, value: number): boolean {
  const { min, max } = definition.constraints ?? {};
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}

function numeric(definition: ValueDefinition, convert: Converter | undefined, raw: unknown): Normalized {
  const wire = finite(raw);
  if (wire === null) return unknown('malformed');
  const shown = convert?.kind === 'numeric' ? convert.toDisplay(wire) : wire;
  if (shown === null) return unknown('out_of_range');
  return inRange(definition, shown) ? known(shown) : unknown('out_of_range');
}

function enumeration(definition: ValueDefinition, convert: Converter | undefined, raw: unknown): Normalized {
  if (convert?.kind === 'shape') {
    const shown = convert.toDisplay(raw);
    return typeof shown === 'string' ? known(shown) : unknown('malformed');
  }
  const index = toInteger(raw);
  if (index === null) return unknown('malformed');
  const label = definition.constraints?.enum?.[Number(index)];
  return index >= 0n && label !== undefined ? known(label) : unknown('out_of_range');
}

function plain(definition: ValueDefinition, raw: NonNullable<unknown>): Normalized {
  const convert = definition.converter ? (CONVERTERS[definition.converter] as Converter) : undefined;
  switch (definition.type) {
    case 'boolean': {
      const value = convert?.kind === 'shape' ? convert.toDisplay(raw) : raw;
      return typeof value === 'boolean' ? known(value) : unknown('malformed');
    }
    case 'enum':
      return enumeration(definition, convert, raw);
    case 'string':
      return typeof raw === 'string' ? known(raw) : unknown('malformed');
    default:
      return numeric(definition, convert, raw);
  }
}

/** The unit another value of the profile names, through its `unit` converter. */
function unitFrom(
  definition: ValueDefinition,
  read: ReadingOf,
  unitDefinition: ValueDefinition | undefined,
): Unit | null {
  if (!definition.unitFrom || !unitDefinition?.converter) return definition.unit;
  const convert = CONVERTERS[unitDefinition.converter] as Converter;
  return convert.kind === 'unit' ? convert.unit(read(definition.unitFrom)) : definition.unit;
}

/** The generic normalizer of one value of a profile (`siblings`: the profile's values, for `unitFrom`). */
export function genericNormalizer(definition: ValueDefinition, siblings: readonly ValueDefinition[]): ValueNormalizer {
  const unitDefinition = siblings.find((candidate) => candidate.key === definition.unitFrom);
  const normalize = reported((raw, read) => plain(definition, raw));
  if (!definition.unitFrom) return normalize;
  return (raw, read, context) => ({
    ...normalize(raw, read, context),
    unit: unitFrom(definition, read, unitDefinition),
  });
}
