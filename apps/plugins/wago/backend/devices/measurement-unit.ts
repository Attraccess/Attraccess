import { MEASUREMENT_UNITS, type EngineeringUnit } from '../../measurement-contract';

const SYMBOLS: Record<EngineeringUnit, string | null> = {
  ampere: 'A',
  volt: 'V',
  watt: 'W',
  'watt-hour': 'Wh',
  percent: '%',
  hertz: 'Hz',
  var: 'var',
  'volt-ampere': 'VA',
  'var-hour': 'varh',
  ratio: null,
  number: null,
  second: 's',
  'pulse-per-kilowatt-hour': 'imp/kWh',
};

const WIRE_FACTORS = new Map<string, number>([
  ...Object.keys(MEASUREMENT_UNITS).map((unit): [string, number] => [unit, 1]),
  ...Object.values(MEASUREMENT_UNITS).map((unit): [string, number] => [unit, 1_000]),
]);

/** The symbol of a configured unit; null for a plain number. */
export const unitSymbol = (unit: string | undefined): string | null => SYMBOLS[unit as EngineeringUnit] ?? null;

/**
 * A measured value in its configured unit. The message says which unit it carries: thousandths, or the whole unit for
 * numbers too large for that.
 */
export const measuredValue = (value: number, wireUnit: string | undefined): number =>
  value / (WIRE_FACTORS.get(wireUnit ?? '') ?? 1);
