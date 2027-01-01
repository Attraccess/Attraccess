// Texts on readers, English and German (formal), Latin-1 only.
import { workOf, type Work } from '../../shared/machine/canHandle';
import type { PrinterFailure } from '../control/failure';
import { textOf } from '../control/refusal';
import type { FilamentState, PrinterSnapshot, PrinterState } from '../drivers/contract';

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
    'Choose the plate in the web app to start this file.',
    'Wählen Sie im Web die Platte, um diese Datei zu starten.',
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
  refresh: ['Refresh', 'Aktualisieren'],
  commandSent: ['The printer is working on it.', 'Der Drucker führt es aus.'],
  filament: ['Filament', 'Filament'],
  externalSpool: ['External spool', 'Externe Spule'],
  slotEmpty: ['empty', 'leer'],
  slotUnknown: ['unknown', 'unbekannt'],
  slotLoaded: ['In the print head', 'Im Druckkopf'],
  remaining: ['{v} left', 'noch {v}'],
  load: ['Load', 'Laden'],
  unload: ['Unload', 'Entladen'],
  material: ['Material', 'Material'],
  color: ['Colour', 'Farbe'],
  readSpool: ['Read tag again', 'Chip neu lesen'],
  identified: ['The printer knows this spool by its tag.', 'Der Drucker erkennt diese Spule an ihrem Chip.'],
  heating: ['Heating', 'Heizt auf'],
  cutting: ['Cutting the filament', 'Schneidet das Filament ab'],
  loading: ['Loading filament', 'Lädt Filament'],
  unloading: ['Unloading filament', 'Entlädt Filament'],
  purging: ['Cleaning the nozzle', 'Spült die Düse'],
  reading: ['Reading the spool', 'Liest die Spule'],
  switching: ['Changing filament', 'Wechselt das Filament'],
  homing: ['Moving to the start position', 'Fährt in die Grundstellung'],
  working: ['Working', 'Arbeitet'],
  problem: ['The printer needs help with the filament.', 'Der Drucker braucht Hilfe beim Filament.'],
  retry: ['Try again', 'Erneut versuchen'],
  problemDone: ['Done, continue', 'Erledigt, weiter'],
  answerRetry: ['Try again', 'Wiederholen'],
  answerDone: ['Continue', 'Weiter'],
  problemAbort: ['Cancel', 'Abbrechen'],
  dryer: ['Dry filament', 'Filament trocknen'],
  dryStart: ['Dry for {h} h at {c} °C', '{h} h bei {c} °C trocknen'],
  dryStop: ['Stop drying', 'Trocknen beenden'],
  drying: ['Drying', 'Trocknet'],
  humidity: ['Humidity {v} %', 'Luftfeuchte {v} %'],
  machine: ['Move and heat', 'Bewegen und heizen'],
  heat: ['Temperature', 'Temperatur'],
  extrude: ['Extrude', 'Extrudieren'],
  move: ['Move', 'Bewegen'],
  nozzleOf: ['Nozzle {a} °C, target {t}', 'Düse {a} °C, Ziel {t}'],
  bedOf: ['Bed {a} °C, target {t}', 'Bett {a} °C, Ziel {t}'],
  nozzleStep: ['Nozzle {v} °C', 'Düse {v} °C'],
  bedStep: ['Bed {v} °C', 'Bett {v} °C'],
  off: ['Off', 'Aus'],
  staysOn: ['Heaters stay on until you switch them off.', 'Die Heizungen bleiben an, bis Sie sie ausschalten.'],
  push: ['Extrude', 'Herausdrücken'],
  pull: ['Retract', 'Zurückziehen'],
  clearQuestion: ['Is the way clear for the print head and the bed?', 'Ist der Weg für Druckkopf und Druckbett frei?'],
  clear: ['The way is clear', 'Der Weg ist frei'],
  home: ['Home all axes', 'Grundstellung anfahren'],
  headLeft: ['Head left', 'Kopf links'],
  headRight: ['Head right', 'Kopf rechts'],
  headFront: ['Head forward', 'Kopf vor'],
  headBack: ['Head back', 'Kopf zurück'],
  headUp: ['Head up', 'Kopf nach oben'],
  headDown: ['Head down', 'Kopf nach unten'],
  bedFront: ['Bed forward', 'Bett vor'],
  bedBack: ['Bed back', 'Bett zurück'],
  bedUp: ['Bed up', 'Bett nach oben'],
  bedDown: ['Bed down', 'Bett nach unten'],
  closer: ['Nozzle closer', 'Düse näher'],
  apart: ['Nozzle away', 'Düse weiter weg'],
  slotFor: ['Which slot for {v}?', 'Welcher Platz für {v}?'],
  colorOf: ['Colour {n} of {m}', 'Farbe {n} von {m}'],
  colorNumber: ['colour {n}', 'Farbe {n}'],
  // The drawn pages, see `tile`.
  'tab-print': ['Print', 'Drucken'],
  'tab-filament': ['Filament', 'Filament'],
  'tab-heat': ['Heat', 'Heizen'],
  'tab-move': ['Move', 'Bewegen'],
  finishedShort: ['Finished', 'Fertig'],
  cancelledShort: ['Cancelled', 'Abgebrochen'],
  failedShort: ['Failed', 'Fehlgeschlagen'],
  needsHelp: ['Needs help', 'Braucht Hilfe'],
  changingShort: ['Changing', 'Wechselt'],
  homingShort: ['Moving', 'In Bewegung'],
  readingShort: ['Reading', 'Liest Spule'],
  ready: ['Ready to print', 'Bereit zum Drucken'],
  chooseFile: ['Choose a file', 'Datei auswählen'],
  busyTitle: ['Busy with the filament', 'Mit dem Filament beschäftigt'],
  helpTitle: ['Needs help with the filament', 'Braucht Hilfe beim Filament'],
  helpFirst: [
    'The printer is waiting for an answer. Open Filament to see what to do.',
    'Der Drucker wartet auf eine Antwort. Öffnen Sie Filament und sehen Sie nach, was zu tun ist.',
  ],
  answerThere: ['Answer on the screen of the printer.', 'Antworten Sie am Bildschirm des Druckers.'],
  // Something short, such as finding the start position or reading a tag.
  busyNow: ['The printer is busy. Wait a moment.', 'Der Drucker ist beschäftigt. Warten Sie einen Moment.'],
  resumeLater: [
    'The print can go on when the printer is done with the filament.',
    'Der Druck kann weitergehen, sobald der Drucker mit dem Filament fertig ist.',
  ],
  busyHint: [
    'You can print again when the printer is done with the filament.',
    'Drucken ist wieder möglich, sobald der Drucker mit dem Filament fertig ist.',
  ],
  offlineHint: [
    'The printer does not answer, so its current state is not known.',
    'Der Drucker antwortet nicht, sein aktueller Zustand ist daher nicht bekannt.',
  ],
  layer: ['layer {n} of {m}', 'Schicht {n} von {m}'],
  unknownMaterial: ['unknown material', 'unbekanntes Material'],
  unknownShort: ['Unknown', 'Unbekannt'],
  notSet: ['Not set', 'Unbekannt'],
  empty: ['Empty', 'Leer'],
  external: ['External', 'Extern'],
  changer: ['Material changer', 'Materialwechsler'],
  dry: ['Dry', 'Trocknen'],
  dryingNow: ['Drying', 'Trocknet'],
  loaded: ['Loaded', 'Geladen'],
  loadingNow: ['Loading', 'Lädt'],
  unloadingNow: ['Unloading', 'Entlädt'],
  loadedNow: ['Loaded now', 'Jetzt geladen'],
  nothingLoaded: ['No filament loaded', 'Kein Filament geladen'],
  nothingLoadedChoose: [
    'No filament loaded. Tap Load under a spool.',
    'Kein Filament geladen. Tippen Sie unter einer Spule auf Laden.',
  ],
  loadAfterDrying: [
    'No filament loaded. Loading is possible after drying.',
    'Kein Filament geladen. Laden ist nach dem Trocknen möglich.',
  ],
  loadWhenReady: [
    'No filament loaded. Loading is possible when the printer is ready.',
    'Kein Filament geladen. Laden ist möglich, sobald der Drucker bereit ist.',
  ],
  changeAfterDrying: ['Loaded. Change it after drying', 'Wechsel erst nach dem Trocknen'],
  changeWhenReady: ['Loaded. Change it when ready', 'Geladen. Wechsel, sobald bereit'],
  notReported: ['The printer does not say what is loaded.', 'Der Drucker meldet nicht, was geladen ist.'],
  atThePrinter: ['Loaded, change it on the printer', 'Geladen, Wechsel nur am Drucker'],
  loadingSlot: ['Loading {v}', 'Lädt {v}'],
  unloadingSlot: ['Unloading {v}', 'Entlädt {v}'],
  'short-heating': ['Heating', 'Heizen'],
  'short-cutting': ['Cutting', 'Schneiden'],
  'short-loading': ['Loading', 'Laden'],
  'short-unloading': ['Unloading', 'Entladen'],
  'short-purging': ['Cleaning', 'Spülen'],
  manualIn: ['Put filament in by hand', 'Filament von Hand einlegen'],
  manualInSteps: [
    'Heat the nozzle for your material, push the filament into the print head, then push it on until it comes out in the new colour.',
    'Heizen Sie die Düse für Ihr Material, schieben Sie das Filament in den Druckkopf und dann weiter, bis es in der neuen Farbe austritt.',
  ],
  manualOut: ['Take filament out by hand', 'Filament von Hand entnehmen'],
  manualOutSteps: [
    'Heat the nozzle for your material, pull the filament back, then take it out of the print head.',
    'Heizen Sie die Düse für Ihr Material, ziehen Sie das Filament zurück und nehmen Sie es aus dem Druckkopf.',
  ],
  toHeat: ['Heat and push filament', 'Heizen und Filament bewegen'],
  editSlot: ['Edit {v}', '{v} bearbeiten'],
  moreMaterials: ['...', '...'],
  ok: ['Done', 'Fertig'],
  save: ['Save', 'Speichern'],
  chooseMaterial: ['Choose a material too.', 'Wählen Sie auch ein Material.'],
  dryTitle: ['Dry {v}', '{v} trocknen'],
  hours: ['Hours', 'Stunden'],
  dryBegin: ['Start drying', 'Trocknen starten'],
  dryNotNow: [
    'Filament can only be dried while nothing is printed.',
    'Filament lässt sich nur trocknen, solange nichts gedruckt wird.',
  ],
  nozzleName: ['Nozzle', 'Düse'],
  bedName: ['Bed', 'Bett'],
  pushFilament: ['Push filament (mm)', 'Filament bewegen (mm)'],
  changing: [
    'The filament is being changed. Until that is over, the printer does nothing else.',
    'Das Filament wird gewechselt. Bis das vorbei ist, macht der Drucker nichts anderes.',
  ],
  heatNotNow: [
    'Temperatures can be changed when the printer is ready or paused.',
    'Temperaturen lassen sich ändern, wenn der Drucker bereit oder pausiert ist.',
  ],
  cold: [
    'To push filament, heat the nozzle to at least {min} °C first.',
    'Um Filament zu bewegen, heizen Sie die Düse zuerst auf mindestens {min} °C.',
  ],
  pushAfterDrying: [
    'Filament can be pushed again after drying.',
    'Filament lässt sich nach dem Trocknen wieder bewegen.',
  ],
  isClear: ['Is the build space clear?', 'Ist der Bauraum frei?'],
  unlock: ['Yes, unlock', 'Ja, freigeben'],
  unlocked: ['Unlocked. Keep the build space clear.', 'Freigegeben. Halten Sie den Bauraum frei.'],
  lock: ['Lock', 'Sperren'],
  notHomed: [
    'Home the printer first, with the button in the middle.',
    'Fahren Sie zuerst die Grundstellung an, mit dem Knopf in der Mitte.',
  ],
  notPaused: [
    'The axes cannot be moved while a print is paused.',
    'Während ein Druck pausiert ist, lassen sich die Achsen nicht bewegen.',
  ],
  moveNotNow: [
    'The axes can be moved again once the printer is ready.',
    'Die Achsen lassen sich wieder bewegen, sobald der Drucker bereit ist.',
  ],
  headOnly: ['Print head', 'Druckkopf'],
  headAndBed: ['Head and bed', 'Druckkopf und Bett'],
  // Which of the two moves is not known.
  distance: ['Up = apart', 'Hoch = auseinander'],
  back: ['Back', 'Hinten'],
  front: ['Front', 'Vorn'],
  left: ['Left', 'Links'],
  right: ['Right', 'Rechts'],
  white: ['White', 'Weiß'],
  black: ['Black', 'Schwarz'],
  grey: ['Grey', 'Grau'],
  silver: ['Silver', 'Silber'],
  red: ['Red', 'Rot'],
  orange: ['Orange', 'Orange'],
  yellow: ['Yellow', 'Gelb'],
  green: ['Green', 'Grün'],
  blue: ['Blue', 'Blau'],
  lightblue: ['Light blue', 'Hellblau'],
  purple: ['Purple', 'Violett'],
  pink: ['Pink', 'Rosa'],
  brown: ['Brown', 'Braun'],
} as const;

export type TextKey = keyof typeof TEXTS;

export const text = (lang: Lang, key: TextKey, values: Record<string, string | number> = {}): string =>
  Object.entries(values).reduce(
    (result, [name, value]) => result.replace(`{${name}}`, String(value)),
    TEXTS[key][lang === 'de' ? 1 : 0] as string,
  );

export const stateText = (lang: Lang, state: PrinterState | null, online: boolean): string =>
  text(lang, !online || state === null ? 'offline' : state);

const WORK: Record<Work, TextKey> = {
  needsHelp: 'needsHelp',
  homing: 'homingShort',
  reading: 'readingShort',
  changing: 'changingShort',
  drying: 'drying',
};
export const workText = (lang: Lang, work: Work): string => text(lang, WORK[work]);

/** What the printer is at, in a word or two. */
export function nowText(lang: Lang, snapshot: PrinterSnapshot): string {
  const work = workOf(snapshot);
  return work ? workText(lang, work) : stateText(lang, snapshot.state, snapshot.online);
}

/** A line of a screen holds this many characters; the host refuses a drawn page with a longer one. */
export const LINE_LENGTH = 160;

/**
 * What the printer or a refusal says, with the signs that the fonts of a reader have and short enough for one line: an
 * error number at the end is never cut away.
 */
export function shortLine(value: string, length = LINE_LENGTH): string {
  const full = value
    .replace(/[‘’‚]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\u0020-\u00ff]/g, '?');
  if (full.length <= length) return full;
  const end = /\s\([\w-]+\)$/.exec(full)?.[0] ?? '';
  const room = length - end.length - 3;
  return `${full.slice(0, room).replace(/\s+\S*$/, '')}...${end}`;
}

export function problemText(lang: Lang, problem: NonNullable<FilamentState['problem']>): string {
  const advice = problem.advice?.[lang];
  // With answers, the advice says the same as the text of the printer, and what to do.
  if (advice && (problem.answers.length || !problem.text)) return advice;
  const said = problem.text?.[lang] ?? text(lang, 'problem');
  return advice ? `${shortLine(said, LINE_LENGTH - advice.length - 1)} ${advice}` : shortLine(said);
}

/** Why something was not done. */
export const failureLine = (failure: PrinterFailure, lang: Lang): string => shortLine(textOf(failure)[lang]);

export function duration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}
