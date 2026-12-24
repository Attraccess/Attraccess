import { useCallback } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { DeviceFailure, getDeviceFailure } from './getDeviceFailure';
import en from './en.json';
import de from './de.json';

/** What the device was needed for. A takeover is a start; a door has no session. */
export type DeviceFailureContext = 'start' | 'end' | 'door';

export interface DeviceFailureText {
  title: string;
  description: string;
}

/** The server's reasons come with and without one. */
const withFullStop = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** Says in plain words that a device kept a session from starting or ending, or a door from moving. */
export function useDeviceFailureText() {
  const { t, language } = useTranslations({ en, de });

  const describe = useCallback(
    (failure: DeviceFailure, context: DeviceFailureContext): DeviceFailureText => {
      const { kind, deviceName, reason } = failure;
      const reasonText = reason?.[language === 'de' ? 'de' : 'en'];
      const what = t(`${context}.${kind}.${deviceName ? 'named' : 'unnamed'}`, { device: deviceName });
      return {
        title: t(`${context}.title`),
        description: reasonText ? `${what} ${t('reason', { reason: withFullStop(reasonText) })}` : what,
      };
    },
    [language, t],
  );

  /** The text for an error of the server, or null when no device is the cause. */
  const describeError = useCallback(
    (error: unknown, context: DeviceFailureContext) => {
      const failure = getDeviceFailure(error);
      return failure && describe(failure, context);
    },
    [describe],
  );

  return { describe, describeError };
}
