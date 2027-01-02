// What is believed of an uploaded file: anybody who may upload chooses its content.
import { PLATE_TYPES, type PlateType } from '../../shared/slicer/options';
import { asNumber } from '../drivers/shared/values';

export const MAX_FILAMENTS = 64;
export const MAX_PLATES = 64;
/** Longest line, tag or name that is looked at; no value of interest is longer. */
export const MAX_LINE_LENGTH = 4096;
/** Largest preview picture. */
export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

const MAX_GRAMS = 100_000;
const MAX_SECONDS = 365 * 86_400;
const MAX_MODEL_LENGTH = 100;
const MAX_TYPE_LENGTH = 40;

const within = (value: number | null, max: number): number | null =>
  value !== null && value > 0 && value <= max ? value : null;

/** Null (unknown) for a weight no print can have; never 0. */
export const believableGrams = (value: number | null): number | null => within(value, MAX_GRAMS);
export const believableSeconds = (value: number | null): number | null => within(value, MAX_SECONDS);

export const modelName = (value: string | null): string | null => value?.slice(0, MAX_MODEL_LENGTH) || null;
export const materialType = (value: string | null): string | null => value?.trim().slice(0, MAX_TYPE_LENGTH) || null;
export const hexColor = (value: string | null): string | null =>
  value && /^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7) : null;
/** The diameter all nozzles share. */
export function nozzleDiameter(values: readonly (string | null | undefined)[]): number | null {
  const [diameter, ...others] = new Set(values.map((value) => asNumber(value)));
  return others.length === 0 ? within(diameter ?? null, 3) : null;
}
export const plateType = (value: unknown): PlateType | null => PLATE_TYPES.find((type) => type === value) ?? null;
/** The position of a filament, starting at 0. */
export const isFilamentIndex = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < MAX_FILAMENTS;
