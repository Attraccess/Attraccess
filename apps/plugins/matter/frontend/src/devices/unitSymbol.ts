import type { CapabilityValueState } from './api';

/** How the UCUM-style unit codes of the catalogue read after the number (percent goes through `PERCENT`). */
export const UNIT_SYMBOL: Record<Exclude<NonNullable<CapabilityValueState['unit']>, '%'>, string> = {
  Cel: '°C',
  W: 'W',
  V: 'V',
  mV: 'mV',
  A: 'A',
  kWh: 'kWh',
  ppm: 'ppm',
  ppb: 'ppb',
  ppt: 'ppt',
  'mg/m3': 'mg/m³',
  'ug/m3': 'µg/m³',
  'ng/m3': 'ng/m³',
  '1/m3': '/m³',
  'Bq/m3': 'Bq/m³',
  lx: 'lx',
  kPa: 'kPa',
  'm3/h': 'm³/h',
  mired: 'mired',
  K: 'K',
  s: 's',
};
