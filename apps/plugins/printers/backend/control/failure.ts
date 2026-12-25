// Why something was not done: a stable code with a text in both languages, the HTTP status follows from the code.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';

const FAILURES = {
  not_allowed: [403, 'You may not do this.', 'Das dürfen Sie nicht.'],
  no_session: [403, 'Start a session on the resource first.', 'Starten Sie zuerst eine Sitzung an der Ressource.'],
  no_printer: [404, 'No printer found.', 'Kein Drucker gefunden.'],
  not_supported: [409, 'This printer cannot do this.', 'Dieser Drucker kann das nicht.'],
  status_only: [
    409,
    'The printer only reports its status. An administrator has to allow control.',
    'Der Drucker meldet nur seinen Status. Ein Administrator muss die Steuerung erlauben.',
  ],
  offline: [409, 'The printer is not reachable.', 'Der Drucker ist nicht erreichbar.'],
  busy: [409, 'The printer is busy.', 'Der Drucker ist belegt.'],
  not_printing: [409, 'Nothing is printing.', 'Es wird nicht gedruckt.'],
  bed_not_confirmed: [
    400,
    'Confirm that the print bed is empty and clean.',
    'Bestätigen Sie, dass das Druckbett leer und sauber ist.',
  ],
  file_missing: [404, 'The file does not exist.', 'Die Datei gibt es nicht.'],
  file_type: [400, 'This printer cannot print this type of file.', 'Diesen Dateityp kann der Drucker nicht drucken.'],
  file_not_sliced: [400, 'The file is not sliced.', 'Die Datei ist nicht gesliced.'],
  file_unreadable: [400, 'The file cannot be read.', 'Die Datei kann nicht gelesen werden.'],
  file_empty: [400, 'The file is empty.', 'Die Datei ist leer.'],
  file_too_large: [
    413,
    'The file is too large. At most {max} MB are allowed.',
    'Die Datei ist zu groß. Erlaubt sind höchstens {max} MB.',
  ],
  upload_running: [409, 'Wait until your other upload is finished.', 'Warten Sie, bis Ihr anderer Upload fertig ist.'],
  too_many_files: [400, 'Delete some of your files first.', 'Löschen Sie zuerst einige Ihrer Dateien.'],
  wrong_model: [
    400,
    'The file was sliced for another printer model.',
    'Die Datei wurde für ein anderes Druckermodell gesliced.',
  ],
  plate_missing: [400, 'The file has no such plate.', 'Die Datei hat keine solche Platte.'],
  mixed_spools: [
    400,
    'A print takes either the external spool or the AMS, not both.',
    'Ein Druck verwendet entweder die externe Spule oder das AMS, nicht beides.',
  ],
  developer_mode_required: [
    409,
    'The printer refused the command. Switch on LAN mode and Developer Mode at the printer.',
    'Der Drucker hat den Befehl abgelehnt. Schalten Sie am Drucker den LAN-Modus und den Entwicklermodus ein.',
  ],
  mapping_needed: [
    400,
    'Choose which material slot to use for each colour.',
    'Wählen Sie für jede Farbe einen Materialplatz.',
  ],
  upload_failed: [
    502,
    'The file could not be sent to the printer.',
    'Die Datei konnte nicht an den Drucker gesendet werden.',
  ],
  rejected: [502, 'The printer refused.', 'Der Drucker hat abgelehnt.'],
  unconfirmed: [
    502,
    'The printer did not confirm it. Look at the printer before trying again.',
    'Der Drucker hat es nicht bestätigt. Sehen Sie am Drucker nach, bevor Sie es erneut versuchen.',
  ],
} as const satisfies Record<string, readonly [number, string, string]>;

export type FailureCode = keyof typeof FAILURES;

/** What a text names, such as `{max}`. */
export type FailureValues = Readonly<Record<string, string | number>>;

export function failureText(code: FailureCode, values: FailureValues = {}): DeviceText {
  const fill = (text: string) =>
    Object.entries(values).reduce((result, [name, value]) => result.replace(`{${name}}`, String(value)), text);
  return { en: fill(FAILURES[code][1]), de: fill(FAILURES[code][2]) };
}

export const failureStatus = (code: FailureCode): number => FAILURES[code][0];

export class PrinterFailure extends Error {
  constructor(
    readonly code: FailureCode,
    readonly values?: FailureValues,
  ) {
    super(code);
    this.name = 'PrinterFailure';
  }
}
