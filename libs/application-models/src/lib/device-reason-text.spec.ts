import { deviceReasonText, knownDeviceReasonText } from './device-reason-text';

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
it.each([
  ['permission_denied', 'You are not allowed to send direct commands', 'Sie dürfen keine direkten Befehle senden'],
  [
    'command_id_conflict',
    'This command ID was already used for another command',
    'Diese Befehls-ID wurde schon für einen anderen Befehl verwendet',
  ],
  ['unknown_device', 'This device no longer exists', 'Dieses Gerät gibt es nicht mehr'],
  ['unknown_endpoint', 'This part no longer exists', 'Dieses Teil gibt es nicht mehr'],
  ['unknown_command', 'This part has no such command', 'Dieses Teil kennt den Befehl nicht'],
  ['invalid_arguments', 'The value is not valid for this command', 'Der Wert passt nicht zu diesem Befehl'],
  ['unsupported_feature', 'The device does not support this', 'Das Gerät unterstützt das nicht'],
  ['device_unreachable', 'The device does not answer', 'Das Gerät antwortet nicht'],
  [
    'device_faulted',
    'The device reports a fault (for example a jammed lock). Clear it at the device first.',
    'Das Gerät meldet eine Störung (zum Beispiel ein verklemmtes Schloss). Beheben Sie sie zuerst am Gerät.',
  ],
  [
    'device_stale',
    'The device has not reported for longer than expected',
    'Das Gerät hat sich länger als erwartet nicht gemeldet',
  ],
  ['sidecar_unavailable', 'The Matter sidecar is not connected', 'Der Matter-Sidecar ist nicht verbunden'],
  [
    'sidecar_incompatible',
    'This Matter sidecar cannot execute commands',
    'Dieser Matter-Sidecar kann keine Befehle ausführen',
  ],
  ['confirmation_required', 'This command needs a confirmation', 'Dieser Befehl braucht eine Bestätigung'],
  [
    'pin_required',
    'This lock requires a PIN for remote operation. Attraccess does not send PINs; turn the requirement off in the lock’s own app.',
    'Dieses Schloss verlangt für die Fernbedienung eine PIN. Attraccess sendet keine PINs; schalten Sie die Anforderung in der App des Schlosses ab.',
  ],
  [
    'command_in_flight',
    'Another command for this part has not finished yet',
    'Ein anderer Befehl für dieses Teil ist noch nicht abgeschlossen',
  ],
  [
    'state_unknown',
    'The current state is not known, so Toggle is not possible. Use “Read now” first.',
    'Der aktuelle Zustand ist unbekannt, daher ist Umschalten nicht möglich. Nutzen Sie zuerst „Jetzt auslesen“.',
  ],
])('says why a command was refused: %s', (code, en, de) => {
  expect(deviceReasonText(code, 'en')).toBe(en);
  expect(deviceReasonText(code, 'de')).toBe(de);
});

it.each([
  'not_sent',
  'contradicted',
  'unconfirmed',
  'rejected',
  'interrupted',
  'sidecar_lost_before_acceptance',
  'sidecar_lost_after_acceptance',
  'unexpected_error',
])('has a text for the outcome %s in both languages', (code) => {
  const [en, de] = [deviceReasonText(code, 'en'), deviceReasonText(code, 'de')];
  for (const text of [en, de]) {
    expect(text).not.toBe(code);
    expect(text).not.toMatch(/Unknown reason|Unbekannter Grund/);
  }
  expect(en).not.toBe(de);
});

it('gives no text for a code nobody knows', () => {
  expect(knownDeviceReasonText('flux_lost')).toBeNull();
  expect(knownDeviceReasonText('The valve is stuck')).toBeNull();
  expect(knownDeviceReasonText('constructor')).toBeNull();
  expect(knownDeviceReasonText('timeout')?.de).toBe('Es kam nicht rechtzeitig eine Antwort');
});
