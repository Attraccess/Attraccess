import { customDeviceReasonText } from '@attraccess/application-models';
import type { DeviceTextDto } from '@attraccess/react-query-client';

/** Reasons that are not about self-defined devices. */
const REASONS: Readonly<Record<string, DeviceTextDto>> = {
  device_unreachable: { en: 'The device does not answer', de: 'Das Gerät antwortet nicht' },
  provider_unavailable: {
    en: 'The devices cannot be read at the moment',
    de: 'Die Geräte können im Moment nicht gelesen werden',
  },
  nothing_yet: { en: 'Nothing to report yet', de: 'Noch nichts zu melden' },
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
  unknown: { en: 'The reason is not known', de: 'Der Grund ist nicht bekannt' },
};

/** A code as plugins write them, in contrast to a sentence or an HTTP status. */
const REASON_CODE = /^[a-z]+(_[a-z]+)+$/;
const UNKNOWN_REASON = { en: 'Unknown reason', de: 'Unbekannter Grund' };

/** The text of a reason code. A code nobody knows here is named as one; a sentence is shown as it is. */
export function deviceReasonText(reason: string | null, language: 'en' | 'de'): string | null {
  if (reason === null) return null;
  const text = customDeviceReasonText(reason) ?? (Object.hasOwn(REASONS, reason) ? REASONS[reason] : undefined);
  if (text) return text[language];
  return REASON_CODE.test(reason) ? `${UNKNOWN_REASON[language]} (${reason})` : reason;
}
