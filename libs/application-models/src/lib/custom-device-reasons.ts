/** Why an HTTP or MQTT device has no value or did not do something. Saved nowhere; a page shows the text. */
export const CUSTOM_DEVICE_REASONS = {
  not_reported: { en: 'Nothing was reported yet', de: 'Bisher wurde nichts gemeldet' },
  stale: { en: 'Nothing was reported for too long', de: 'Seit zu langer Zeit wurde nichts gemeldet' },
  broker_disconnected: {
    en: 'The MQTT server is not connected',
    de: 'Der MQTT-Server ist nicht verbunden',
  },
  no_mqtt_servers: {
    en: 'No MQTT server is set up yet',
    de: 'Es ist noch kein MQTT-Server eingerichtet',
  },
  search_failed: { en: 'The search on this server failed', de: 'Die Suche auf diesem Server ist fehlgeschlagen' },
  device_offline: { en: 'The device says it is offline', de: 'Das Gerät meldet sich als offline' },
  availability_unknown: {
    en: 'The device has not said yet whether it is online',
    de: 'Das Gerät hat noch nicht gemeldet, ob es online ist',
  },
  connection_refused: { en: 'The address refuses the connection', de: 'Die Adresse lehnt die Verbindung ab' },
  host_not_found: { en: 'The host name is not known', de: 'Der Hostname ist nicht bekannt' },
  network_unreachable: { en: 'The address cannot be reached', de: 'Die Adresse ist nicht erreichbar' },
  certificate_invalid: { en: 'The certificate is not trusted', de: 'Dem Zertifikat wird nicht vertraut' },
  connection_lost: {
    en: 'The connection broke off before the answer was complete',
    de: 'Die Verbindung brach ab, bevor die Antwort vollständig war',
  },
  too_many_redirects: { en: 'The address redirects too often', de: 'Die Adresse leitet zu oft weiter' },
  timeout: { en: 'There was no answer in time', de: 'Es kam nicht rechtzeitig eine Antwort' },
  no_reply: { en: 'The device did not reply in time', de: 'Das Gerät hat nicht rechtzeitig geantwortet' },
  answer_too_large: { en: 'The answer is too large', de: 'Die Antwort ist zu groß' },
  not_json: {
    en: 'The text is not JSON, so no value can be taken from it',
    de: 'Der Text ist kein JSON, deshalb lässt sich kein Wert daraus lesen',
  },
  value_missing: { en: 'There is no value at this place', de: 'An dieser Stelle steht kein Wert' },
  value_invalid: {
    en: 'The value does not fit the type or the choices of the state',
    de: 'Der Wert passt nicht zum Typ oder zu den Auswahlwerten des Zustands',
  },
  secret_missing: {
    en: 'A password, token or secret header value has to be entered',
    de: 'Ein Passwort, Token oder geheimer Header-Wert muss eingegeben werden',
  },
  secret_unreadable: {
    en: 'The stored login can no longer be decrypted. Enter it again.',
    de: 'Die gespeicherten Zugangsdaten lassen sich nicht mehr entschlüsseln. Geben Sie sie neu ein.',
  },
  secret_address_open: {
    en: 'The address depends on an argument, so a stored secret is not sent to it in a test. Enter the secret again.',
    de: 'Die Adresse hängt von einem Argument ab, deshalb wird ein gespeichertes Geheimnis im Test nicht dorthin gesendet. Geben Sie es neu ein.',
  },
  address_invalid: { en: 'The address is not valid', de: 'Die Adresse ist ungültig' },
  request_invalid: {
    en: 'The method or a header is not valid',
    de: 'Die Methode oder ein Header ist ungültig',
  },
  topic_invalid: {
    en: 'The topic is empty or contains a wildcard',
    de: 'Das Topic ist leer oder enthält einen Platzhalter',
  },
  failed: { en: 'It failed for an unknown reason', de: 'Es ist aus unbekanntem Grund fehlgeschlagen' },
} as const satisfies Record<string, { en: string; de: string }>;

export type CustomDeviceReason = keyof typeof CUSTOM_DEVICE_REASONS;
/** Besides the reasons with a text: the status of an HTTP answer, such as `HTTP 404`. */
export type CustomDeviceReasonCode = CustomDeviceReason | `HTTP ${number}`;

/** The text of a reason; null for anything that is to be shown as it is. */
export const customDeviceReasonText = (reason: string | null | undefined): { en: string; de: string } | null =>
  reason && Object.hasOwn(CUSTOM_DEVICE_REASONS, reason) ? CUSTOM_DEVICE_REASONS[reason as CustomDeviceReason] : null;
