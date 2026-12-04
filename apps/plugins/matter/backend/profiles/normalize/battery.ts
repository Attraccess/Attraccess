// Battery (Power Source with the BAT feature). BatPercentRemaining counts half percents (0..200). The charge level and
// the replacement flag are separate values: an unknown percentage stays unknown even when the level is known.
import { booleanValue, known, reported, scaledInteger, toInteger, unknown, type ValueNormalizer } from './values';

const CHARGE_LEVELS = ['ok', 'warning', 'critical'] as const;

export const batteryPercent: ValueNormalizer = reported((raw) => scaledInteger(raw, 2, { min: 0n, max: 200n }));

export const batteryChargeLevel: ValueNormalizer = reported((raw) => {
  const integer = toInteger(raw);
  if (integer === null) return unknown('malformed');
  const level = CHARGE_LEVELS[Number(integer)];
  return integer >= 0n && level !== undefined ? known(level) : unknown('out_of_range');
});

export const batteryReplacementNeeded: ValueNormalizer = booleanValue;
