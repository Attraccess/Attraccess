// Texts on readers, English and German (formal), Latin-1 only.
import type { PrinterFailure } from '../control/failure';
import { textOf } from '../control/refusal';
import type { PrinterState } from '../drivers/contract';

export type Lang = 'en' | 'de';

const TEXTS = {
  tile: ['3D printer', '3D-Drucker'],
  offline: ['Not reachable', 'Nicht erreichbar'],
  idle: ['Ready', 'Bereit'],
  preparing: ['Preparing', 'Vorbereitung'],
  printing: ['Printing', 'Druckt'],
  paused: ['Paused', 'Pausiert'],
  finished: ['Print finished', 'Druck fertig'],
  cancelled: ['Print cancelled', 'Druck abgebrochen'],
  failed: ['Print failed', 'Druck fehlgeschlagen'],
  error: ['Printer error', 'Druckerfehler'],
  timeLeft: ['{t} left', 'noch {t}'],
  nozzle: ['Nozzle {a} °C', 'Düse {a} °C'],
  bed: ['Bed {a} °C', 'Bett {a} °C'],
  pause: ['Pause', 'Pausieren'],
  resume: ['Resume', 'Fortsetzen'],
  cancel: ['Cancel print', 'Druck abbrechen'],
  lightOn: ['Light on', 'Licht an'],
  lightOff: ['Light off', 'Licht aus'],
  printMine: ['Print my file', 'Meine Datei drucken'],
  cancelTitle: ['Cancel print?', 'Druck abbrechen?'],
  cancelBody: [
    'The print is lost and cannot be continued.',
    'Der Druck geht verloren und kann nicht fortgesetzt werden.',
  ],
  keep: ['Keep printing', 'Weiter drucken'],
  myFiles: ['My files', 'Meine Dateien'],
  noFiles: ['Upload a sliced file in the web app first.', 'Laden Sie zuerst im Web eine Slicer-Datei hoch.'],
  previous: ['Previous', 'Vorherige'],
  next: ['More', 'Weitere'],
  estimate: ['About {v}', 'Etwa {v}'],
  unknown: ['No estimate', 'Keine Schätzung'],
  needsWeb: [
    'Choose the plate or materials in the web app to start this file.',
    'Wählen Sie im Web die Platte oder die Materialien, um diese Datei zu starten.',
  ],
  bedQuestion: ['Is the print bed empty and clean?', 'Ist das Druckbett leer und sauber?'],
  bedEmpty: ['Bed is empty', 'Bett ist leer'],
  start: ['Start print', 'Druck starten'],
  sending: ['Sending to the printer...', 'Wird an den Drucker gesendet...'],
  unconfirmed: [
    'The printer did not confirm the start. Look at the printer.',
    'Der Drucker hat den Start nicht bestätigt. Sehen Sie am Drucker nach.',
  ],
  sent: ['The printer has started.', 'Der Drucker hat begonnen.'],
  needsSession: [
    'Start a session on this resource to use the printer.',
    'Starten Sie eine Sitzung an dieser Ressource, um den Drucker zu verwenden.',
  ],
  membersMayNot: ['Only managers can control this printer.', 'Diesen Drucker können nur Verantwortliche steuern.'],
  statusOnly: ['This printer can only be watched here.', 'Dieser Drucker kann hier nur beobachtet werden.'],
  status: ['Show status', 'Status anzeigen'],
  done: ['Done', 'Erledigt'],
} as const;

export type TextKey = keyof typeof TEXTS;

export const text = (lang: Lang, key: TextKey, values: Record<string, string | number> = {}): string =>
  Object.entries(values).reduce(
    (result, [name, value]) => result.replace(`{${name}}`, String(value)),
    TEXTS[key][lang === 'de' ? 1 : 0] as string,
  );

export const stateText = (lang: Lang, state: PrinterState | null, online: boolean): string =>
  text(lang, !online || state === null ? 'offline' : state);

/** A line of a screen holds this many characters. */
export const LINE_LENGTH = 160;

/** Why something was not done, short enough for one line: an error number at the end is never cut away. */
export function failureLine(failure: PrinterFailure, lang: Lang): string {
  const full = textOf(failure)
    [lang].replace(/[‘’‚]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\u0020-\u00ff]/g, '?');
  if (full.length <= LINE_LENGTH) return full;
  const end = /\s\([\w-]+\)$/.exec(full)?.[0] ?? '';
  const room = LINE_LENGTH - end.length - 3;
  return `${full.slice(0, room).replace(/\s+\S*$/, '')}...${end}`;
}

export function duration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}
