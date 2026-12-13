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
