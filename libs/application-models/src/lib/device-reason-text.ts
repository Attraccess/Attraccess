import { customDeviceReasonText } from './custom-device-reasons';

/** A text in both languages of the app. */
export interface DeviceReasonText {
  en: string;
  de: string;
}

/** Reasons that are not about HTTP or MQTT devices. */
const REASONS: Readonly<Record<string, DeviceReasonText>> = {
  device_unreachable: { en: 'The device does not answer', de: 'Das Gerät antwortet nicht' },
  provider_unavailable: {
    en: 'The devices cannot be read at the moment',
    de: 'Die Geräte können im Moment nicht gelesen werden',
  },
  nothing_yet: { en: 'Nothing to report yet', de: 'Noch nichts zu melden' },
  // Companion for iPad. What people read when they start or stop a session, or lock an iPad by hand.
  ipad_app_not_open: {
    en: 'Open the Attraccess app on the iPad, then try again.',
    de: 'Öffnen Sie die Attraccess-App auf dem iPad und versuchen Sie es dann erneut.',
  },
  ipad_does_it_once_opened: {
    en: 'The Attraccess app on the iPad is not open. The iPad does this as soon as somebody opens it.',
    de: 'Die Attraccess-App auf dem iPad ist nicht geöffnet. Das iPad führt die Aktion aus, sobald jemand sie öffnet.',
  },
  ipad_lock_not_permitted: {
    en: 'iPadOS does not let the app lock this iPad. An administrator has to set up the iPad for locking.',
    de: 'iPadOS lässt die App dieses iPad nicht sperren. Ein Administrator muss das iPad für die Sperre einrichten.',
  },
  ipad_override_active: {
    en: 'The iPad was opened with the PIN. An administrator has to choose “Hand back to the server” in the app first.',
    de: 'Das iPad wurde mit der PIN geöffnet. Ein Administrator muss in der App zuerst „An den Server zurückgeben“ wählen.',
  },
  ipad_app_closed: {
    en: 'The app is not open. This is normal while somebody uses the iPad.',
    de: 'Die App ist nicht geöffnet. Das ist normal, während jemand das iPad benutzt.',
  },
  not_connected: { en: 'Not connected', de: 'Nicht verbunden' },
  not_connected_yet: {
    en: 'Not connected since Attraccess started',
    de: 'Seit dem Start von Attraccess nicht verbunden',
  },
  channel_disabled: { en: 'The channel is switched off', de: 'Der Kanal ist deaktiviert' },
  configuration_pending: {
    en: 'The configuration was not applied yet',
    de: 'Die Konfiguration wurde noch nicht übernommen',
  },
  hardware_unavailable: { en: 'The hardware does not answer', de: 'Die Hardware antwortet nicht' },
  too_many_restarts: { en: 'It restarted too often', de: 'Es wurde zu oft neu gestartet' },
  other_device_at_address: {
    en: 'Another device answers at its address',
    de: 'Unter der Adresse antwortet ein anderes Gerät',
  },
  device_error: { en: 'The device reported an error', de: 'Das Gerät hat einen Fehler gemeldet' },
  password_missing: { en: 'Its password is not stored', de: 'Das Passwort ist nicht gespeichert' },
  password_rejected: { en: 'It rejected the stored password', de: 'Das gespeicherte Passwort wurde abgelehnt' },
  reconnecting: { en: 'The connection is being set up again', de: 'Die Verbindung wird neu aufgebaut' },
  null_from_device: { en: 'The device says it has no value', de: 'Das Gerät meldet, dass es keinen Wert hat' },
  malformed: {
    en: 'The device reported a value that cannot be read',
    de: 'Das Gerät hat einen nicht lesbaren Wert gemeldet',
  },
  out_of_range: {
    en: 'The device reported a value outside the allowed range',
    de: 'Das Gerät hat einen Wert außerhalb des zulässigen Bereichs gemeldet',
  },
  invalid_reading: {
    en: 'The device marked its measurement as invalid',
    de: 'Das Gerät hat seine Messung als ungültig gekennzeichnet',
  },
  unsupported_feature: { en: 'The device does not support this', de: 'Das Gerät unterstützt das nicht' },
  runtime_check: {
    en: 'The software on the controller is being checked',
    de: 'Die Software auf dem Controller wird geprüft',
  },
  runtime_update: {
    en: 'The software on the controller is being updated or has to be updated',
    de: 'Die Software auf dem Controller wird aktualisiert oder muss aktualisiert werden',
  },
  sidecar_disconnected: { en: 'The Matter sidecar is not connected', de: 'Der Matter-Sidecar ist nicht verbunden' },
  storage_detached: {
    en: 'Matter is paused: the sidecar has no storage attached',
    de: 'Matter pausiert: Der Sidecar hat keinen Speicher angebunden',
  },
  reports_lost: {
    en: 'Reports got lost; the values are being read again',
    de: 'Meldungen gingen verloren; die Werte werden neu gelesen',
  },
  insecure_transport: {
    en: 'The connection to the Matter sidecar is not encrypted',
    de: 'Die Verbindung zum Matter-Sidecar ist nicht verschlüsselt',
  },
  other_instance: {
    en: 'Another Attraccess instance runs Matter',
    de: 'Eine andere Attraccess-Instanz betreibt Matter',
  },
  // Why the Matter plugin refuses a command, in the words of its own page.
  permission_denied: {
    en: 'You are not allowed to send direct commands',
    de: 'Sie dürfen keine direkten Befehle senden',
  },
  command_id_conflict: {
    en: 'This command ID was already used for another command',
    de: 'Diese Befehls-ID wurde schon für einen anderen Befehl verwendet',
  },
  unknown_device: { en: 'This device no longer exists', de: 'Dieses Gerät gibt es nicht mehr' },
  unknown_endpoint: { en: 'This part no longer exists', de: 'Dieses Teil gibt es nicht mehr' },
  unknown_command: { en: 'This part has no such command', de: 'Dieses Teil kennt den Befehl nicht' },
  invalid_arguments: { en: 'The value is not valid for this command', de: 'Der Wert passt nicht zu diesem Befehl' },
  device_faulted: {
    en: 'The device reports a fault (for example a jammed lock). Clear it at the device first.',
    de: 'Das Gerät meldet eine Störung (zum Beispiel ein verklemmtes Schloss). Beheben Sie sie zuerst am Gerät.',
  },
  device_stale: {
    en: 'The device has not reported for longer than expected',
    de: 'Das Gerät hat sich länger als erwartet nicht gemeldet',
  },
  sidecar_unavailable: { en: 'The Matter sidecar is not connected', de: 'Der Matter-Sidecar ist nicht verbunden' },
  sidecar_incompatible: {
    en: 'This Matter sidecar cannot execute commands',
    de: 'Dieser Matter-Sidecar kann keine Befehle ausführen',
  },
  confirmation_required: { en: 'This command needs a confirmation', de: 'Dieser Befehl braucht eine Bestätigung' },
  pin_required: {
    en: 'This lock requires a PIN for remote operation. Attraccess does not send PINs; turn the requirement off in the lock’s own app.',
    de: 'Dieses Schloss verlangt für die Fernbedienung eine PIN. Attraccess sendet keine PINs; schalten Sie die Anforderung in der App des Schlosses ab.',
  },
  command_in_flight: {
    en: 'Another command for this part has not finished yet',
    de: 'Ein anderer Befehl für dieses Teil ist noch nicht abgeschlossen',
  },
  state_unknown: {
    en: 'The current state is not known, so Toggle is not possible. Use “Read now” first.',
    de: 'Der aktuelle Zustand ist unbekannt, daher ist Umschalten nicht möglich. Nutzen Sie zuerst „Jetzt auslesen“.',
  },
  // How a command ended. Shown beside the outcome, so they do not repeat it, and shared with other plugins.
  not_sent: { en: 'The command never reached the device', de: 'Der Befehl hat das Gerät nie erreicht' },
  contradicted: {
    en: 'The device reports another value than requested',
    de: 'Das Gerät meldet einen anderen als den angeforderten Wert',
  },
  unconfirmed: { en: 'The command is not repeated', de: 'Der Befehl wird nicht wiederholt' },
  rejected: { en: 'The device gave no reason', de: 'Das Gerät hat keinen Grund genannt' },
  interrupted: {
    en: 'Attraccess restarted while the command was under way',
    de: 'Attraccess wurde neu gestartet, während der Befehl lief',
  },
  sidecar_lost_before_acceptance: {
    en: 'The connection to the Matter sidecar was lost before an answer',
    de: 'Die Verbindung zum Matter-Sidecar brach vor einer Antwort ab',
  },
  sidecar_lost_after_acceptance: {
    en: 'The connection to the Matter sidecar was lost after the command was accepted',
    de: 'Die Verbindung zum Matter-Sidecar brach ab, nachdem der Befehl angenommen war',
  },
  unexpected_error: { en: 'An unexpected error occurred', de: 'Ein unerwarteter Fehler ist aufgetreten' },
  lock_jammed: { en: 'The lock is jammed', de: 'Das Schloss klemmt' },
  door_jammed: { en: 'The door is jammed', de: 'Die Tür klemmt' },
  subscription_established: { en: 'The device reports to Attraccess', de: 'Das Gerät meldet sich bei Attraccess' },
  subscription_lost: { en: 'The device stopped reporting', de: 'Das Gerät meldet nichts mehr' },
  subscription_alive: { en: 'The device gave a sign of life', de: 'Das Gerät hat ein Lebenszeichen gegeben' },
  connected: { en: 'Connected', de: 'Verbunden' },
  disconnected: { en: 'Not connected', de: 'Nicht verbunden' },
  discovery_pending: {
    en: 'The device is being searched for in the network',
    de: 'Das Gerät wird im Netzwerk gesucht',
  },
  check_in_missed: {
    en: 'The sleeping device did not check in as expected',
    de: 'Das schlafende Gerät hat sich nicht wie erwartet gemeldet',
  },
  checked_in: { en: 'The device checked in', de: 'Das Gerät hat sich gemeldet' },
  peer_left: { en: 'The device left the Matter network', de: 'Das Gerät hat das Matter-Netzwerk verlassen' },
  node_restarted: { en: 'The device restarted', de: 'Das Gerät wurde neu gestartet' },
  // Why a Zigbee device of the Zigbee2MQTT plugin has no value or did not do something.
  bridge_offline: {
    en: 'Zigbee2MQTT is offline or does not answer',
    de: 'Zigbee2MQTT ist offline oder antwortet nicht',
  },
  broker_unreachable: { en: 'The MQTT server cannot be reached', de: 'Der MQTT-Server ist nicht erreichbar' },
  disabled_in_zigbee2mqtt: {
    en: 'The device is disabled in Zigbee2MQTT',
    de: 'Das Gerät ist in Zigbee2MQTT deaktiviert',
  },
  interview_failed: {
    en: 'Zigbee2MQTT could not read what the device can do',
    de: 'Zigbee2MQTT konnte nicht lesen, was das Gerät kann',
  },
  json_disabled: {
    en: 'Zigbee2MQTT publishes no JSON, so no values can be read',
    de: 'Zigbee2MQTT veröffentlicht kein JSON, daher können keine Werte gelesen werden',
  },
  name_not_usable_in_a_topic: {
    en: 'Its name cannot be used in an MQTT topic. Rename the device.',
    de: 'Sein Name lässt sich nicht in einem MQTT-Topic verwenden. Benennen Sie das Gerät um.',
  },
  unknown_action: { en: 'The device has no such action', de: 'Das Gerät kennt diese Aktion nicht' },
  argument_invalid: { en: 'A value is not valid for this action', de: 'Ein Wert passt nicht zu dieser Aktion' },
  argument_missing: { en: 'No value was given', de: 'Es wurde kein Wert angegeben' },
  message_not_json: { en: 'The message is not valid JSON', de: 'Die Nachricht ist kein gültiges JSON' },
  message_not_an_object: {
    en: 'The message has to be a JSON object, such as {"state": "ON"}',
    de: 'Die Nachricht muss ein JSON-Objekt sein, zum Beispiel {"state": "ON"}',
  },
  unknown: { en: 'The reason is not known', de: 'Der Grund ist nicht bekannt' },
};

/** A code as plugins write them, in contrast to a sentence or an HTTP status. */
const REASON_CODE = /^[a-z]+(_[a-z]+)+$/;
const UNKNOWN_REASON = { en: 'Unknown reason', de: 'Unbekannter Grund' };

/** The text of a reason code; null for a code nobody knows and for anything that is no code. */
export function knownDeviceReasonText(reason: string | null | undefined): DeviceReasonText | null {
  if (!reason) return null;
  return customDeviceReasonText(reason) ?? (Object.hasOwn(REASONS, reason) ? REASONS[reason] : null);
}

/** The text of a reason code. A code nobody knows here is named as one; a sentence is shown as it is. */
export function deviceReasonText(reason: string, language: 'en' | 'de'): string;
export function deviceReasonText(reason: string | null, language: 'en' | 'de'): string | null;
export function deviceReasonText(reason: string | null, language: 'en' | 'de'): string | null {
  if (reason === null) return null;
  const text = knownDeviceReasonText(reason);
  if (text) return text[language];
  return REASON_CODE.test(reason) ? `${UNKNOWN_REASON[language]} (${reason})` : reason;
}
