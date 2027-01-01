// HMS messages, `print_error` and refused commands, as the printer's screen and Bambu's wiki number them.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { CERTIFICATE_CHANGED_FAULT, type PrinterFault, type PrinterRefusal, type PrinterState } from '../contract';
import { asNumber, asObject } from '../shared/values';

/** `print_error` of a print that somebody stopped: at the printer, or by command. */
export const CANCEL_ERRORS: readonly number[] = [0x0300400c, 0x0500400e];

/** Bambu's text for a number in upper case hex, when it is known. */
export type ErrorText = (code: string) => DeviceText | null;

const hex = (value: number): string => (value >>> 0).toString(16).toUpperCase().padStart(8, '0');

const inBoth = (make: (language: 'en' | 'de') => string): DeviceText => ({ en: make('en'), de: make('de') });

const WIKI = 'https://wiki.bambulab.com';
/** Print errors have no pages of their own: this one lists them all. Most of the other messages have none either. */
const ERROR_PAGE = inBoth((language) => `${WIKI}/${language}/hms/error-code`);

const HMS_PAGE = inBoth((language) => `${WIKI}/${language}/hms/home`);

const SEVERITY: Record<number, PrinterFault['severity']> = { 1: 'serious', 2: 'serious', 3: 'warning', 4: 'info' };

/** Bambu's text with the number beside it, or what kind of message it is. */
function described(known: DeviceText | null | undefined, code: string, kind: DeviceText): DeviceText {
  return inBoth((language) => (known ? `${known[language]} (${code})` : `${kind[language]} ${code}`));
}

export function hmsFault(attr: number, code: number, errorText?: ErrorText): PrinterFault {
  const digits = `${hex(attr)}${hex(code)}`;
  const groups = digits.match(/.{4}/g) as string[];
  return {
    code: `HMS_${groups.join('-')}`,
    // The upper half of `code` is the message's level: 1 fatal, 2 serious, 3 common, 4 information.
    severity: SEVERITY[code >>> 16] ?? 'warning',
    text: described(errorText?.(digits), groups.join('-'), { en: 'Printer message', de: 'Meldung des Druckers' }),
    url: HMS_PAGE,
  };
}

const numbered = (error: number) => {
  const digits = hex(error);
  return { digits, code: `${digits.slice(0, 4)}-${digits.slice(4)}` };
};

/** `serious` while the print waits for somebody; once it has failed, `warning`: only the print is lost. */
export function printFault(
  error: number,
  severity: PrinterFault['severity'] = 'serious',
  errorText?: ErrorText,
): PrinterFault {
  const { digits, code } = numbered(error);
  const text = described(errorText?.(digits), code, { en: 'Print error', de: 'Druckfehler' });
  return { code, severity, text, url: ERROR_PAGE };
}

/** Why the printer refused a command. */
export function refusalOf(error: number, errorText?: ErrorText): PrinterRefusal {
  const { digits, code } = numbered(error);
  return { code, text: errorText?.(digits) ?? null, url: ERROR_PAGE };
}

/** The messages of the health management system that stand at the moment. */
export function hmsFaults(print: Record<string, unknown>, errorText?: ErrorText): PrinterFault[] {
  const list: PrinterFault[] = [];
  for (const item of Array.isArray(print['hms']) ? print['hms'].slice(0, 30) : []) {
    const entry = asObject(item);
    const attr = asNumber(entry?.['attr']);
    const code = asNumber(entry?.['code']);
    if (attr !== null && code !== null) list.push(hmsFault(attr, code, errorText));
  }
  return list;
}

export function faults(
  print: Record<string, unknown>,
  state: PrinterState | null,
  errorText?: ErrorText,
): PrinterFault[] {
  const error = asNumber(print['print_error']);
  const messages = hmsFaults(print, errorText);
  if (!error || CANCEL_ERRORS.includes(error)) return messages;
  return [printFault(error, state === 'failed' ? 'warning' : 'serious', errorText), ...messages];
}

export const CERTIFICATE_CHANGED: PrinterFault = {
  code: CERTIFICATE_CHANGED_FAULT,
  severity: 'serious',
  text: {
    en: 'The printer shows another certificate than the one remembered. Check the printer, then accept the certificate in the settings of the printer.',
    de: 'Der Drucker zeigt ein anderes Zertifikat als das gemerkte. Prüfen Sie den Drucker und nehmen Sie dann das Zertifikat in den Einstellungen des Druckers an.',
  },
};
