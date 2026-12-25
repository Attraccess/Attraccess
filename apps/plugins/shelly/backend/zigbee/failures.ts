// What a Zigbee call that failed tells the person: the "Switch to Zigbee" steps show it in the language of the page.
import { HttpException } from '@nestjs/common';
import { toDeviceCommunicationException } from '../devices/device-errors';
import { problemOf } from '../provider/failures';

/** Why the Shelly cannot be asked now. */
export type ZigbeeProblem = 'unreachable' | 'password' | 'other_device' | 'refused';

const PROBLEMS: Record<string, ZigbeeProblem> = {
  password_missing: 'password',
  password_rejected: 'password',
  other_device_at_address: 'other_device',
  device_error: 'refused',
};

export const zigbeeProblemOf = (error: unknown): ZigbeeProblem => PROBLEMS[problemOf(error).reason] ?? 'unreachable';

export const refusal = (status: number, en: string, de: string, message = en): HttpException =>
  new HttpException({ statusCode: status, message, text: { en, de } }, status);

const TEXTS: Record<ZigbeeProblem, [en: string, de: string]> = {
  unreachable: [
    'The Shelly does not answer over Wi-Fi. Check that it has power and is in the network.',
    'Der Shelly antwortet nicht über WLAN. Prüfen Sie, ob er Strom hat und im Netzwerk ist.',
  ],
  password: [
    'The Shelly is protected and Attraccess has no working admin password for it. Store it in the settings of the Shelly.',
    'Der Shelly ist geschützt und Attraccess hat kein funktionierendes Admin-Passwort dafür. Hinterlegen Sie es in den Einstellungen des Shelly.',
  ],
  other_device: [
    'Another device answers at the address of this Shelly. Search for devices to find its new address.',
    'Unter der Adresse dieses Shelly antwortet ein anderes Gerät. Suchen Sie nach Geräten, um seine neue Adresse zu finden.',
  ],
  refused: ['The Shelly refused this. Try again.', 'Der Shelly hat das abgelehnt. Versuchen Sie es erneut.'],
};

/** Keeps the status and the technical message, for logs and the API. */
export function zigbeeFailure(error: unknown): HttpException {
  const failure = toDeviceCommunicationException(error);
  return refusal(failure.getStatus(), ...TEXTS[zigbeeProblemOf(error)], failure.message);
}
