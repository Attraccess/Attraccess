// What is wrong with what an administrator entered, in both languages; the HTTP status follows from the code.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import type { TestResult, TestResultCode } from '../drivers/contract';

type InputCode = 'invalid' | 'duplicate' | 'assigned' | 'resource_missing' | 'missing' | 'connection';

const ERRORS = {
  brand: ['invalid', 'Unknown printer brand.', 'Unbekannte Druckermarke.'],
  host: ['invalid', 'Enter a host name or an IP address.', 'Geben Sie einen Hostnamen oder eine IP-Adresse ein.'],
  port: ['invalid', 'The port is not valid.', 'Der Port ist ungültig.'],
  required: ['invalid', '{field} is required.', '{field} ist erforderlich.'],
  empty_name: ['invalid', 'The name is empty.', 'Der Name ist leer.'],
  setting: ['invalid', 'Unknown setting.', 'Unbekannte Einstellung.'],
  days: [
    'invalid',
    'The number of days has to be between 1 and {max}.',
    'Die Anzahl der Tage muss zwischen 1 und {max} liegen.',
  ],
  upload_limit: [
    'invalid',
    'The upload limit is not valid. It has to be between 1 and {max} MB.',
    'Die Upload-Grenze ist ungültig. Sie muss zwischen 1 und {max} MB liegen.',
  ],
  no_confirmation: [
    'invalid',
    'This printer brand has no confirmation flow.',
    'Diese Druckermarke hat kein Bestätigungsverfahren.',
  ],
  other_printer: [
    'invalid',
    'This address belongs to another printer. Add it as a new one.',
    'Diese Adresse gehört zu einem anderen Drucker. Fügen Sie ihn als neuen Drucker hinzu.',
  ],
  missing: ['missing', 'The printer does not exist.', 'Den Drucker gibt es nicht.'],
  added_already: ['duplicate', 'This printer has been added already.', 'Dieser Drucker wurde schon hinzugefügt.'],
  address_used: [
    'duplicate',
    'Another printer uses this address already.',
    'Ein anderer Drucker verwendet diese Adresse bereits.',
  ],
  machine_missing: ['resource_missing', 'The resource does not exist.', 'Die Ressource gibt es nicht.'],
  machine_taken: ['assigned', 'The resource has a printer already.', 'Die Ressource hat bereits einen Drucker.'],
  not_added: [
    'connection',
    'The printer could not be added. {why}',
    'Der Drucker konnte nicht hinzugefügt werden. {why}',
  ],
  not_changed: [
    'connection',
    'The printer could not be changed. {why}',
    'Der Drucker konnte nicht geändert werden. {why}',
  ],
} as const satisfies Record<string, readonly [InputCode, string, string]>;

const TEST_FAILURES: Record<TestResultCode, DeviceText> = {
  ok: { en: '', de: '' },
  status_only: { en: '', de: '' },
  auth_failed: { en: 'The printer refused the credentials.', de: 'Der Drucker hat die Zugangsdaten abgelehnt.' },
  unreachable: { en: 'The printer is not reachable.', de: 'Der Drucker ist nicht erreichbar.' },
  wrong_device: {
    en: 'No printer of this brand answers as expected. Check the address, and the serial number if there is one.',
    de: 'Kein Drucker dieser Marke antwortet wie erwartet. Prüfen Sie die Adresse und, falls angegeben, die Seriennummer.',
  },
};

export class PrinterInputError extends Error {
  readonly code: InputCode;
  readonly text: DeviceText;

  constructor(
    key: keyof typeof ERRORS,
    values: Readonly<Record<string, string | number | DeviceText>> = {},
    readonly test?: TestResult,
  ) {
    const [code, en, de] = ERRORS[key];
    const fill = (template: string, language: 'en' | 'de') =>
      Object.entries(values).reduce(
        (result, [name, value]) =>
          result.replace(`{${name}}`, typeof value === 'object' ? value[language] : String(value)),
        template,
      );
    const text = { en: fill(en, 'en'), de: fill(de, 'de') };
    super(text.en);
    this.name = 'PrinterInputError';
    this.code = code;
    this.text = text;
  }
}

export const connectionError = (key: 'not_added' | 'not_changed', test: TestResult): PrinterInputError =>
  new PrinterInputError(key, { why: TEST_FAILURES[test.result] }, test);
