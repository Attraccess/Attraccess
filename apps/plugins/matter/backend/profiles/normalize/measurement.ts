// Temperature and relative humidity: Matter sends hundredths (°C, %RH). The device's MinMeasuredValue and
// MaxMeasuredValue become the value's constraints; a value outside them, or outside the cluster's range, is unknown.
import { known, reported, toInteger, unknown, type Normalized, type ValueNormalizer } from './values';

type Range = { min: number; max: number };

/** The cluster's own raw range (hundredths): int16 from -273.15 °C for temperature, 0..100 % for humidity. */
const CLUSTER_RANGE = {
  temperature: { min: -27315, max: 32767 },
  humidity: { min: 0, max: 10000 },
} as const satisfies Record<string, Range>;

/** A reported bound in hundredths, or null when it is unknown, `null` or outside the cluster's range. */
function bound(raw: unknown, range: Range): number | null {
  const integer = toInteger(raw);
  if (integer === null) return null;
  const value = Number(integer);
  return value >= range.min && value <= range.max ? value : null;
}

function measurement(kind: keyof typeof CLUSTER_RANGE): ValueNormalizer {
  const range = CLUSTER_RANGE[kind];
  return reported((raw, read): Normalized => {
    const min = bound(read('minMeasuredValue'), range) ?? range.min;
    const max = bound(read('maxMeasuredValue'), range) ?? range.max;
    const constraints = { min: min / 100, max: max / 100, step: 0.01 };
    const integer = toInteger(raw);
    if (integer === null) return { ...unknown('malformed'), constraints };
    const value = Number(integer);
    if (value < min || value > max) return { ...unknown('out_of_range'), constraints };
    return { ...known(value / 100), constraints };
  });
}

export const temperatureValue = measurement('temperature');
export const humidityValue = measurement('humidity');
