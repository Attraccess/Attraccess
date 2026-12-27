// A printer as device nodes, the Devices page and the resource page see it. Keys are stored in flows: never change one.
import {
  MAIN_DEVICE_PART,
  type DeviceAction,
  type DeviceAttention,
  type DeviceDescription,
  type DeviceEvent,
  type DeviceHealth,
  type DeviceState,
  type DeviceText,
} from '@attraccess/plugins-backend-sdk';
import {
  currentFaults,
  PRINTER_STATES,
  type Capability,
  type PrinterSnapshot,
  type PrinterState,
} from '../drivers/contract';
import type { PrinterRow } from '../storage';

const t = (en: string, de: string): DeviceText => ({ en, de });

export const STATE_NAMES: Record<PrinterState, DeviceText> = {
  idle: t('Ready', 'Bereit'),
  preparing: t('Preparing', 'Vorbereitung'),
  printing: t('Printing', 'Druckt'),
  paused: t('Paused', 'Pausiert'),
  finished: t('Finished', 'Fertig'),
  cancelled: t('Cancelled', 'Abgebrochen'),
  failed: t('Failed', 'Fehlgeschlagen'),
  error: t('Error', 'Fehler'),
};

const number = (key: string, name: DeviceText, unit: string, extra: Partial<DeviceState> = {}): DeviceState => ({
  key,
  name,
  type: 'number',
  unit,
  ...extra,
});

export const DEVICE_STATES: readonly DeviceState[] = [
  {
    key: 'state',
    name: t('Print state', 'Druckstatus'),
    type: 'enum',
    options: PRINTER_STATES.map((value) => ({ value, name: STATE_NAMES[value] })),
  },
  number('progress', t('Progress', 'Fortschritt'), '%', { min: 0, max: 100 }),
  number('remaining', t('Time left', 'Restzeit'), 'min'),
  { key: 'finishAt', name: t('Done at', 'Fertig um'), type: 'datetime' },
  number('layer', t('Layer', 'Schicht'), ''),
  number('totalLayers', t('Layers', 'Schichten'), ''),
  { key: 'fileName', name: t('File', 'Datei'), type: 'text' },
  number('nozzle', t('Nozzle temperature', 'Düsentemperatur'), '°C'),
  number('bed', t('Bed temperature', 'Betttemperatur'), '°C'),
  number('chamber', t('Chamber temperature', 'Bauraumtemperatur'), '°C'),
  { key: 'light', name: t('Light', 'Licht'), type: 'boolean' },
  number('materialUsed', t('Material used', 'Verbrauchtes Material'), 'g', { cumulative: true, readable: true }),
  number('printHours', t('Print hours', 'Druckstunden'), 'h', { cumulative: true, readable: true }),
  { key: 'error', name: t('Error', 'Fehlermeldung'), type: 'text' },
];

const event = (key: string, name: DeviceText): DeviceEvent => ({ key, name });

export const DEVICE_EVENTS: readonly DeviceEvent[] = [
  event('started', t('Print started', 'Druck gestartet')),
  event('finished', t('Print finished', 'Druck fertig')),
  event('failed', t('Print failed', 'Druck fehlgeschlagen')),
  event('cancelled', t('Print cancelled', 'Druck abgebrochen')),
  event('paused', t('Print paused', 'Druck pausiert')),
  event('resumed', t('Print resumed', 'Druck fortgesetzt')),
  event('errorRaised', t('Error raised', 'Fehler gemeldet')),
];

const ACTIONS: readonly (DeviceAction & { needs: Capability })[] = [
  { key: 'pause', name: t('Pause', 'Pausieren'), timeoutSeconds: 20, confirms: true, needs: 'pause' },
  { key: 'resume', name: t('Resume', 'Fortsetzen'), timeoutSeconds: 20, confirms: true, needs: 'pause' },
  {
    key: 'cancel',
    name: t('Cancel print', 'Druck abbrechen'),
    timeoutSeconds: 20,
    confirms: true,
    guard: { text: t('The running print is lost.', 'Der laufende Druck geht verloren.') },
    needs: 'cancel',
  },
  {
    key: 'light',
    name: t('Light', 'Licht'),
    arguments: [{ key: 'on', name: t('On', 'Ein'), type: 'boolean', required: true, default: true }],
    // The only thing that stays: a print is never started, paused or cancelled again.
    sets: [{ state: 'light', argument: 'on' }],
    timeoutSeconds: 20,
    confirms: true,
    needs: 'light',
  },
  {
    key: 'start',
    name: t('Start a file on the printer', 'Datei auf dem Drucker starten'),
    arguments: [{ key: 'path', name: t('File path', 'Dateipfad'), type: 'text', required: true }],
    timeoutSeconds: 30,
    confirms: true,
    guard: {
      text: t(
        'The printer starts printing. Make sure the bed is empty.',
        'Der Drucker beginnt zu drucken. Stellen Sie sicher, dass das Druckbett leer ist.',
      ),
    },
    needs: 'start',
  },
];

/** What to do about a printer that takes no commands, English and German: it differs by brand. */
function statusOnlyText(driver: string): [string, string] {
  if (driver === 'bambu')
    return [
      'The printer only reports its status. Switch on LAN mode and Developer Mode at the printer.',
      'Der Drucker meldet nur seinen Status. Schalten Sie am Drucker den LAN-Modus und den Entwicklermodus ein.',
    ];
  if (driver === 'octoprint')
    return [
      'OctoPrint only reports the status. Enter an API key that may control the printer.',
      'OctoPrint meldet nur den Status. Tragen Sie einen API-Schlüssel ein, der den Drucker steuern darf.',
    ];
  return [
    'The printer only reports its status and takes no commands.',
    'Der Drucker meldet nur seinen Status und nimmt keine Befehle an.',
  ];
}

function attention(printer: PrinterRow, snapshot: PrinterSnapshot): DeviceAttention[] {
  const link = `/devices/printers/${printer.id}/settings`;
  const items: DeviceAttention[] = currentFaults(snapshot)
    .filter((fault) => fault.severity !== 'info')
    .slice(0, 5)
    .map((fault) => ({
      key: `fault-${fault.code}`,
      severity: fault.severity === 'serious' ? 'danger' : 'warning',
      text: t(fault.text, fault.text),
      link,
    }));
  if (snapshot.online && !snapshot.controllable)
    items.push({
      key: 'status-only',
      severity: 'warning',
      text: t(...statusOnlyText(printer.driver)),
      link,
    });
  return items;
}

/** `capabilities`: what the printer could do when last heard; null before that, then everything is offered. */
export function describePrinter(
  printer: PrinterRow,
  snapshot: PrinterSnapshot,
  health: DeviceHealth,
  capabilities: ReadonlySet<Capability> | null,
): DeviceDescription {
  const actions = ACTIONS.filter((action) => !capabilities || capabilities.has(action.needs)).map(
    ({ needs: _needs, ...action }) => action,
  );
  return {
    id: String(printer.id),
    name: printer.name,
    health,
    removable: true,
    renamable: true,
    attention: attention(printer, snapshot),
    parts: [
      {
        key: MAIN_DEVICE_PART,
        name: t('3D printer', '3D-Drucker'),
        states: DEVICE_STATES,
        events: DEVICE_EVENTS,
        actions,
      },
    ],
  };
}
