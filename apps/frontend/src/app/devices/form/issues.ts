import type { DeviceTextDto } from '@attraccess/react-query-client';

export interface DeviceIssue {
  /** Where it is in the definition, such as `states.1.source.topic`; `name` is the device's own. */
  path: string;
  message: string;
  /** The same in German, where the API knows it. */
  messageDe?: string;
}

/** What is wrong with a definition, as the API says it; null when it failed for another reason. */
export function issuesOf(error: unknown): DeviceIssue[] | null {
  const body = (error as { body?: unknown } | null)?.body as { code?: unknown; issues?: unknown } | undefined;
  if (body?.code !== 'CUSTOM_DEVICE_INVALID' || !Array.isArray(body.issues)) return null;
  return body.issues as DeviceIssue[];
}

const INVALID: DeviceTextDto = { en: 'This is missing or not valid', de: 'Das fehlt oder ist ungültig' };

/** The API says these in English only; where it sends `messageDe`, that one counts. */
const MESSAGES: Readonly<Record<string, string>> = {
  'Enter one topic without + and #.': 'Geben Sie ein einzelnes Topic ohne + und # ein.',
  'Use + and # only for whole levels, and # only at the end.':
    'Verwenden Sie + und # nur für ganze Ebenen und # nur am Ende.',
  'Enter a place such as ENERGY.Power or sensors[0].value.':
    'Geben Sie eine Stelle wie ENERGY.Power oder sensors[0].value ein.',
  'Enter a full address such as http://192.168.1.20/status, or choose a connection.':
    'Geben Sie eine vollständige Adresse wie http://192.168.1.20/status ein oder wählen Sie eine Verbindung.',
  'Do not put a login into the address. Enter it in a connection.':
    'Schreiben Sie keine Zugangsdaten in die Adresse. Geben Sie sie in einer Verbindung ein.',
  'Enter a name.': 'Geben Sie einen Namen ein.',
  'Enter a value.': 'Geben Sie einen Wert ein.',
  'This server does not exist.': 'Wählen Sie einen MQTT-Server, den es gibt.',
  'Online and offline must be different.': 'Online und offline müssen verschieden sein.',
  'Enter at least one choice.': 'Geben Sie mindestens einen Auswahlwert ein.',
  'This is none of the choices.': 'Das ist keiner der Auswahlwerte.',
  'This is set twice.': 'Das wird zweimal gesetzt.',
  'This is no value of the state.': 'Diesen Wert hat der Zustand nicht.',
  'Choose a state.': 'Wählen Sie einen Zustand.',
  'Choose what the state becomes.': 'Wählen Sie, was der Zustand wird.',
  'Enter this secret.': 'Geben Sie diesen geheimen Wert ein.',
  'The address changed. Enter this secret again, so it is not sent to another server unnoticed.':
    'Die Adresse hat sich geändert. Geben Sie diesen geheimen Wert neu ein, damit er nicht unbemerkt an einen anderen Server geht.',
  'Use letters, digits, - and _, starting with a letter':
    'Verwenden Sie Buchstaben, Ziffern, - und _ und beginnen Sie mit einem Buchstaben',
  'Not a valid header name': 'Kein gültiger Name für einen Header',
  'Enter an address such as http://192.168.1.20': 'Geben Sie eine Adresse wie http://192.168.1.20 ein',
  'This key is used twice': 'Diesen Schlüssel gibt es zweimal',
  'This ID is used twice': 'Diese ID gibt es zweimal',
  'Choose a connection of this device': 'Wählen Sie eine Verbindung dieses Geräts',
};

/** What the schema says when nobody wrote a message for it; it helps nobody who is not a developer. */
const FROM_SCHEMA = /^(Invalid|Too small|Too big|Required|Unrecognized|Expected|No matching)/;
const UNKNOWN_ARGUMENT = /^The action has no argument "(.*)"\.$/;

export function issueText({ message, messageDe }: Omit<DeviceIssue, 'path'>, language: 'en' | 'de'): string {
  if (FROM_SCHEMA.test(message)) return INVALID[language];
  if (language === 'en') return message;
  if (messageDe !== undefined) return messageDe;
  const argument = UNKNOWN_ARGUMENT.exec(message);
  if (argument) return `Die Aktion hat keine Eingabe „${argument[1]}“.`;
  return Object.hasOwn(MESSAGES, message) ? MESSAGES[message] : message;
}
