import { useNumberFormatter } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { useMatterTranslations } from '../i18n';
import type { CapabilityValueState } from './api';

const NUMBER: Intl.NumberFormatOptions = { maximumFractionDigits: 3 };
/** Percent as the language writes it: "50%" in English, "50 %" in German. */
const PERCENT: Intl.NumberFormatOptions = { style: 'unit', unit: 'percent', maximumFractionDigits: 3 };
/** Matter's level range (Level Control CurrentLevel): 0 to 254. */
const LEVEL_MAX = 254;
/** How the UCUM-style unit codes of the catalogue read after the number (percent goes through `PERCENT`). */
const UNIT_SYMBOL: Record<Exclude<NonNullable<CapabilityValueState['unit']>, '%'>, string> = {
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

/**
 * A capability value as a person reads it: a number with its unit in the current language, a translated boolean or
 * enum, or why it is unknown. Never raw JSON.
 */
export function useFormatCapabilityValue() {
  const { t, tExists } = useMatterTranslations();
  const formatNumber = useNumberFormatter(NUMBER);
  const formatPercent = useNumberFormatter(PERCENT);
  return useCallback(
    (profileKey: string, value: CapabilityValueState): string => {
      if (value.value === null) return t(`devices.capabilities.unknown.${value.unknownReason ?? 'not_reported'}`);
      if (typeof value.value === 'number' && profileKey === 'dimmable' && value.key === 'level') {
        const percent = Math.round((value.value / LEVEL_MAX) * 100);
        return t('devices.capabilities.level', { percent: formatPercent(percent), level: formatNumber(value.value) });
      }
      if (typeof value.value === 'number') {
        if (value.unit === '%') return formatPercent(value.value);
        const text = formatNumber(value.value);
        return value.unit ? `${text} ${UNIT_SYMBOL[value.unit]}` : text;
      }
      if (typeof value.value === 'boolean') {
        const key = `profiles.booleans.${profileKey}.${value.key}.${String(value.value)}`;
        return tExists(key) ? t(key) : t(value.value ? 'devices.state.yes' : 'devices.state.no');
      }
      const key = `profiles.enum.${value.value}`;
      return tExists(key) ? t(key) : value.value;
    },
    [t, tExists, formatNumber, formatPercent],
  );
}
