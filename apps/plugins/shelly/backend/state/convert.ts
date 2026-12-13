// Raw values of a Shelly status as Attraccess shows them. A value the device does not give is never turned into 0 or
// off: it has a reason instead.

export type Value = number | boolean | string;
export type Fields = Record<string, unknown>;

/** Why a status that was read holds no usable value. */
export type MissingReason = 'not_reported' | 'null_from_device' | 'malformed' | 'out_of_range' | 'invalid_reading';
export type ReadValue = { value: Value; reason: null } | { value: null; reason: MissingReason };
export type Converter = (raw: unknown) => ReadValue;

export const isRecord = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const record = (value: unknown): Fields => (isRecord(value) ? value : {});
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const missing = (reason: MissingReason): ReadValue => ({ value: null, reason });
export const known = (value: Value): ReadValue => ({ value, reason: null });

export const onOff: Converter = (raw) => (typeof raw === 'boolean' ? known(raw) : missing('malformed'));

/** Meters take nine decimals; six (1 mWh) already keep every digit a Shelly counts, and never print as `1e-7`. */
const DECIMALS = 6;
const rounded = (value: number) => Number(value.toFixed(DECIMALS)) + 0;

/** Watts, volts, amperes and degrees, as the device gives them. */
export const measured: Converter = (raw) =>
  typeof raw === 'number' && Number.isFinite(raw) ? known(rounded(raw)) : missing('malformed');

const kilowattHours =
  (perKilowattHour: number): Converter =>
  (raw) => {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return missing('malformed');
    return raw < 0 ? missing('out_of_range') : known(rounded(raw / perKilowattHour));
  };
export const fromWattHours = kilowattHours(1000);
/** Gen1 `meters` count Watt-minutes; Gen1 `emeters` and Gen2+ count Wh. */
export const fromWattMinutes = kilowattHours(60_000);

/** A position or brightness; Gen1 reports -1 or 101 while it does not know where a cover is. */
export const percent: Converter = (raw) => {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return missing('malformed');
  return raw < 0 || raw > 100 ? missing('out_of_range') : known(rounded(raw));
};

/** One field of a component: nothing at all when the device does not have it, a reason when it has no value now. */
export function field<K extends string>(
  key: K,
  from: Fields,
  name: string,
  convert: Converter,
): Partial<Record<K, ReadValue>> {
  if (!Object.hasOwn(from, name) || from[name] === undefined) return {};
  const raw = from[name];
  return { [key]: raw === null ? missing('null_from_device') : convert(raw) } as Partial<Record<K, ReadValue>>;
}
