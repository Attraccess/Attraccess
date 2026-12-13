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
};

/** The text of a reason code; a sentence, or a code nobody knows here, is shown as it is. */
export function deviceReasonText(reason: string | null, language: 'en' | 'de'): string | null {
  if (reason === null) return null;
  const text = customDeviceReasonText(reason) ?? (Object.hasOwn(REASONS, reason) ? REASONS[reason] : undefined);
  return text?.[language] ?? reason;
}
