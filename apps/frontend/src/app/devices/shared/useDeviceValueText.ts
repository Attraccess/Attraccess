import type { DeviceOptionDto, DeviceReadingDto, DeviceStateType } from '@attraccess/react-query-client';
import { useDateTimeFormatter, useNumberFormatter } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { useSharedTranslations } from './useSharedTranslations';

export interface DeviceValueKind {
  type: `${DeviceStateType}`;
  unit?: string | null;
  options?: readonly DeviceOptionDto[];
}

const NUMBER_FORMAT: Intl.NumberFormatOptions = { maximumFractionDigits: 3 };

/** Puts one value of a device into words: named choices, on and off, numbers and times as people write them. */
export function useDeviceValueText() {
  const { t, language } = useSharedTranslations();
  const formatNumber = useNumberFormatter(NUMBER_FORMAT);
  const formatTime = useDateTimeFormatter({ showSeconds: true });

  return useCallback(
    ({ type, unit, options }: DeviceValueKind, value: NonNullable<DeviceReadingDto['value']>): string => {
      const named = options?.find((option) => option.value === String(value))?.name[language];
      if (named) return named;
      if (typeof value === 'boolean') return t(value ? 'on' : 'off');
      if (type === 'datetime') return String(formatTime(value as string, String(value)));
      const text = typeof value === 'number' ? formatNumber(value) : value;
      return unit ? `${text} ${unit}` : text;
    },
    [t, language, formatNumber, formatTime],
  );
}
