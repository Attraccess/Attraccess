// A printer as the pages of the tile see it: an H2S with an AMS and a spool on its holder.
import type { MachineView } from '../../api/views';
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot } from '../../drivers/contract';

export type { MachineView };

const slot = (number: number, name: string, patch: Partial<MaterialSlot>): MaterialSlot => ({
  slot: number,
  name,
  loaded: true,
  active: false,
  type: null,
  color: null,
  remainingPercent: null,
  remainingGrams: null,
  changer: 0,
  identified: false,
  drying: null,
  ...patch,
});

export const sample = (patch: Partial<MachineView> = {}): MachineView => ({
  printerId: 1,
  name: 'H2S Workshop',
  online: true,
  state: 'idle',
  starting: null,
  progress: null,
  remainingSeconds: null,
  rights: {
    manager: false,
    hasSession: true,
    control: true,
    cancel: true,
    upload: true,
    start: true,
    camera: true,
    details: true,
    mayStartSession: true,
    sessionHelps: true,
    mayPrint: true,
  },
  controllable: true,
  capabilities: [
    'start',
    'pause',
    'cancel',
    'light',
    'materials',
    'load',
    'slot-settings',
    'rfid',
    'drying',
    'filament-retry',
    'nozzle-heat',
    'bed-heat',
    'extrude',
    'move',
  ],
  fileExtensions: ['.3mf'],
  fileName: null,
  layer: null,
  totalLayers: null,
  temperatures: { nozzle: 182, nozzleTarget: 245, bed: 61, bedTarget: 75, chamber: null },
  light: true,
  materials: [
    slot(0, 'A1', { type: 'PLA', color: '#000000', remainingPercent: 82 }),
    slot(1, 'A2', { type: 'PETG', color: '#ff6a13', remainingPercent: 40, active: true, identified: true }),
    slot(2, 'A3', { loaded: false }),
    slot(3, 'A4', { type: 'PLA', color: '#8fd3dc', remainingPercent: 6 }),
    slot(EXTERNAL_SPOOL_SLOT, 'External spool', { type: 'TPU', color: '#7b4bb3', changer: null }),
  ],
  filament: {
    operation: null,
    problem: null,
    changers: [
      {
        id: 0,
        name: 'AMS 2 Pro',
        humidityPercent: 37,
        temperature: 24,
        drying: { active: false, minutesLeft: null, maxTemperature: 65, blocked: null },
      },
    ],
  },
  homed: true,
  bedAxis: 'z',
  nozzleDiameter: 0.4,
  maxTemperatures: { nozzle: 350, bed: 120 },
  usedGrams: null,
  estimated: false,
  faults: [],
  ...patch,
});

export const printing = (): MachineView =>
  sample({
    state: 'printing',
    progress: 42,
    remainingSeconds: 5040,
    fileName: 'Bracket for the laser cutter.3mf',
    layer: 84,
    totalLayers: 200,
  });

/** Paused, and somebody changes the filament meanwhile. */
export const pausedForChange = (): MachineView =>
  sample({
    ...printing(),
    state: 'paused',
    filament: changing().filament,
  });

export const drying = (): MachineView => {
  const { filament } = sample();
  const active = { active: true, minutesLeft: 270, maxTemperature: 65, blocked: null };
  return sample({
    temperatures: { nozzle: 24, nozzleTarget: 0, bed: 61, bedTarget: 75, chamber: null },
    filament: { ...filament, changers: [{ ...filament.changers[0], drying: active }] },
  });
};

export const homing = (): MachineView =>
  sample({ homed: false, filament: { ...sample().filament, operation: { step: 'homing', slot: null } } });

/** The most one page has to hold: three full changers, a change, long names. */
export function crowded(): MachineView {
  const one = sample();
  const [changer] = one.filament.changers;
  const look = { type: 'PETG-CF', color: '#0a2b3c', remainingPercent: 100 };
  return sample({
    name: 'Bambu Lab H2S in the workshop, left side',
    fileName: `${'Bracket for the laser cutter, '.repeat(6)}plate 2.3mf`,
    materials: [
      ...[0, 1, 2].flatMap((unit) =>
        [1, 2, 3, 4].map((place) =>
          slot(4 * unit + place - 1, `${'ABC'[unit]}${place}`, { ...look, changer: unit, active: unit + place === 1 }),
        ),
      ),
      slot(EXTERNAL_SPOOL_SLOT, 'External spool', { ...look, changer: null }),
    ],
    filament: {
      operation: { step: 'loading', slot: 3 },
      problem: null,
      changers: [0, 1, 2].map((id) => ({ ...changer, id })),
    },
  });
}

export const changing = (): MachineView =>
  sample({ filament: { ...sample().filament, operation: { step: 'loading', slot: 3 } } });

export const needsHelp = (): MachineView =>
  sample({
    filament: {
      ...sample().filament,
      problem: {
        code: 'waiting',
        text: {
          en: 'AMS A Slot 2 filament has run out.',
          de: 'Das Filament in Slot 2 von AMS A ist aufgebraucht.',
        },
        advice: {
          en: 'Look at the nozzle. If filament has come out, continue. If not, push the filament forward a little and try again.',
          de: 'Sehen Sie auf die Düse. Ist Filament ausgetreten, machen Sie weiter. Wenn nicht, schieben Sie das Filament etwas nach und versuchen Sie es erneut.',
        },
        answers: ['retry', 'done', 'abort'],
      },
    },
  });

/** Two AMS and an AMS HT. */
export function twoUnits(): MachineView {
  const one = sample();
  const [changer] = one.filament.changers;
  return sample({
    materials: [
      ...one.materials,
      ...[4, 5, 6, 7].map((number) => slot(number, `B${number - 3}`, { type: 'ABS', color: '#c12e1f', changer: 1 })),
      slot(128, 'HT-A', { type: 'PA', color: '#ffffff', changer: 128 }),
    ],
    filament: {
      ...one.filament,
      changers: [changer, { ...changer, id: 1, name: 'AMS' }, { ...changer, id: 128, name: 'AMS HT' }],
    },
  });
}
