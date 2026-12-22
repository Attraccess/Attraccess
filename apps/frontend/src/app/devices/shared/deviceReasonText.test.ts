import { expect, it } from 'vitest';
import { deviceReasonText } from './deviceReasonText';

it('shows a reason nobody knows as it is', () => {
  expect(deviceReasonText('HTTP 404', 'de')).toBe('HTTP 404');
  expect(deviceReasonText('nothing_yet', 'de')).toBe('Noch nichts zu melden');
  expect(deviceReasonText(null, 'en')).toBeNull();
});

it('names the reasons that plugins report', () => {
  expect(deviceReasonText('null_from_device', 'de')).toBe('Das Gerät meldet, dass es keinen Wert hat');
  expect(deviceReasonText('sidecar_disconnected', 'en')).toBe('The Matter sidecar is not connected');
  expect(deviceReasonText('runtime_check', 'de')).toBe('Die Software auf dem Controller wird geprüft');
});

it('names a code it does not know as an unknown reason', () => {
  expect(deviceReasonText('flux_lost', 'en')).toBe('Unknown reason (flux_lost)');
  expect(deviceReasonText('flux_lost', 'de')).toBe('Unbekannter Grund (flux_lost)');
  expect(deviceReasonText('The valve is stuck', 'de')).toBe('The valve is stuck');
});

// The sixteen refusals of the Matter plugin (`COMMAND_REFUSALS`), listed here because core does not import plugins.
const REFUSALS = [
  'permission_denied',
  'command_id_conflict',
  'unknown_device',
  'unknown_endpoint',
  'unknown_command',
  'invalid_arguments',
  'unsupported_feature',
  'device_unreachable',
  'device_faulted',
  'device_stale',
  'sidecar_unavailable',
  'sidecar_incompatible',
  'confirmation_required',
  'pin_required',
  'command_in_flight',
  'state_unknown',
];
const OUTCOMES = [
  'not_sent',
  'contradicted',
  'unconfirmed',
  'rejected',
  'interrupted',
  'sidecar_lost_before_acceptance',
  'sidecar_lost_after_acceptance',
  'unexpected_error',
];

it.each([...REFUSALS, ...OUTCOMES])('has a text for %s in both languages', (code) => {
  for (const language of ['en', 'de'] as const) {
    const text = deviceReasonText(code, language);
    expect(text).not.toBe(code);
    expect(text).not.toMatch(/Unknown reason|Unbekannter Grund/);
  }
});

it('tells what to do about a faulted device, and keeps the texts shared with readings', () => {
  expect(deviceReasonText('device_faulted', 'en')).toBe(
    'The device reports a fault (for example a jammed lock). Clear it at the device first.',
  );
  expect(deviceReasonText('device_faulted', 'de')).toBe(
    'Das Gerät meldet eine Störung (zum Beispiel ein verklemmtes Schloss). Beheben Sie sie zuerst am Gerät.',
  );
  expect(deviceReasonText('device_unreachable', 'en')).toBe('The device does not answer');
  expect(deviceReasonText('unsupported_feature', 'de')).toBe('Das Gerät unterstützt das nicht');
});
