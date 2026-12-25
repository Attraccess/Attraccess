// HMS messages and `print_error`, as the printer's screen and Bambu's wiki number them.
import { CERTIFICATE_CHANGED_FAULT, type PrinterFault, type PrinterState } from '../contract';
import { asNumber, asObject } from '../shared/values';

/** `print_error` of a print that somebody stopped: at the printer, or by command. */
export const CANCEL_ERRORS: readonly number[] = [0x0300400c, 0x0500400e];

const hex = (value: number): string => (value >>> 0).toString(16).toUpperCase().padStart(8, '0');

const SEVERITY: Record<number, PrinterFault['severity']> = { 1: 'serious', 2: 'serious', 3: 'warning', 4: 'info' };

export function hmsFault(attr: number, code: number): PrinterFault {
  const groups = `${hex(attr)}${hex(code)}`.match(/.{4}/g) as string[];
  const id = `HMS_${groups.join('-')}`;
  return {
    code: id,
    // The upper half of `code` is the message's level: 1 fatal, 2 serious, 3 common, 4 information.
    severity: SEVERITY[code >>> 16] ?? 'warning',
    text: id,
    url: `https://wiki.bambulab.com/en/x1/troubleshooting/hmscode/${groups.join('_')}`,
  };
}

/** `serious` while the print waits for somebody; once it has failed, `warning`: only the print is lost. */
export function printFault(error: number, severity: PrinterFault['severity'] = 'serious'): PrinterFault {
  const digits = hex(error);
  const code = `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return {
    code,
    severity,
    text: `Print error ${code}`,
    url: `https://e.bambulab.com/query.php?lang=en&code=${digits}`,
  };
}

/** The messages of the health management system that stand at the moment. */
export function hmsFaults(print: Record<string, unknown>): PrinterFault[] {
  const list: PrinterFault[] = [];
  for (const item of Array.isArray(print['hms']) ? print['hms'].slice(0, 30) : []) {
    const entry = asObject(item);
    const attr = asNumber(entry?.['attr']);
    const code = asNumber(entry?.['code']);
    if (attr !== null && code !== null) list.push(hmsFault(attr, code));
  }
  return list;
}

export function faults(print: Record<string, unknown>, state: PrinterState | null): PrinterFault[] {
  const error = asNumber(print['print_error']);
  const messages = hmsFaults(print);
  if (!error || CANCEL_ERRORS.includes(error)) return messages;
  return [printFault(error, state === 'failed' ? 'warning' : 'serious'), ...messages];
}

export const CERTIFICATE_CHANGED: PrinterFault = {
  code: CERTIFICATE_CHANGED_FAULT,
  severity: 'serious',
  text: 'The printer shows another certificate than the one remembered. Check the printer, then accept the certificate in the settings of the printer.',
};
