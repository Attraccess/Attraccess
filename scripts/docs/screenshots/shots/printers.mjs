// 3D Printers: the demo has no printers, so these shots answer the plugin's reads with a made-up one. Start the instance
// with the printers plugin as well.
import { withAnswers } from '../answers.mjs';

const cy = (name) => `[data-cy="${name}"]`;

/** The printer's own card, with its header and tabs. */
const tile = '[data-cy^="resource-card-plugin:printers"]';

const field = (key, en, de, type = 'text') => ({ key, label: { en, de }, type, required: false });
const setup = ['Bambu Lab', 'Prusa', 'OctoPrint', 'Klipper'].map((name, index) => ({
  id: ['bambu', 'prusalink', 'octoprint', 'moonraker'][index],
  name,
  setup: [field('host', 'Address', 'Adresse')],
  fileExtensions: ['.gcode'],
  authorize: false,
}));

const machine = (t) => ({
  printerId: 1,
  name: t('Prusa am Fenster', 'Prusa by the window'),
  online: true,
  state: 'printing',
  progress: 62,
  remainingSeconds: 2880,
  rights: {
    manager: true,
    hasSession: true,
    control: true,
    cancel: true,
    upload: true,
    start: true,
    camera: false,
    details: true,
  },
  controllable: true,
  capabilities: ['pause', 'cancel', 'start', 'upload', 'files', 'light'],
  fileExtensions: ['.bgcode', '.gcode'],
  fileName: t('halterung.bgcode', 'bracket.bgcode'),
  layer: 101,
  totalLayers: 164,
  temperatures: { nozzle: 215, nozzleTarget: 215, bed: 60, bedTarget: 60, chamber: null },
  light: true,
  materials: [],
  filament: { operation: null, changers: [], problem: null },
  homed: null,
  bedAxis: 'y',
  maxTemperatures: { nozzle: 300, bed: 100 },
  usedGrams: 21,
  estimated: true,
  faults: [],
});

const slot = (index, type, color, more) => ({
  slot: index,
  name: `A${index + 1}`,
  type,
  color,
  loaded: type !== null,
  active: false,
  remainingPercent: null,
  identified: false,
  changer: 0,
  drying: null,
  ...more,
});

/** A printer with a material changer that is ready to be operated by hand. */
const withChanger = (t) => ({
  ...machine(t),
  name: 'Bambu Lab P1S',
  state: 'idle',
  progress: 0,
  remainingSeconds: null,
  capabilities: [
    ...['pause', 'cancel', 'start', 'upload', 'files', 'light', 'materials', 'slot-settings', 'load', 'rfid'],
    ...['drying', 'filament-retry', 'extrude', 'move', 'nozzle-heat', 'bed-heat'],
  ],
  fileName: null,
  layer: null,
  totalLayers: null,
  temperatures: { nozzle: 187, nozzleTarget: 220, bed: 54, bedTarget: 60, chamber: null },
  materials: [
    slot(0, 'PLA', '#1f79c1', { active: true }),
    slot(1, 'PLA', '#f4ee2a', { identified: true, remainingPercent: 64 }),
    slot(2, 'PETG', '#161616'),
    slot(3, null, null),
  ],
  filament: {
    operation: null,
    changers: [
      {
        id: 0,
        name: 'AMS 2 Pro',
        humidityPercent: 23,
        temperature: 24,
        drying: { active: false, minutesLeft: null, maxTemperature: 65, blocked: null },
      },
    ],
    problem: null,
  },
  homed: true,
  bedAxis: 'z',
  usedGrams: null,
});

/** The same printer at work. */
const atWork = (t) => {
  const { state, progress, remainingSeconds, fileName, layer, totalLayers, temperatures, usedGrams } = machine(t);
  return {
    ...withChanger(t),
    ...{ state, progress, remainingSeconds, layer, totalLayers, temperatures, usedGrams },
    fileName: fileName.replace('.bgcode', '.gcode.3mf'),
  };
};

export default [
  {
    name: 'printers-add',
    path: async (page) => {
      // Never search the real network of whoever takes the pictures.
      await page.route('**/api/printers/discover', (route) => route.fulfill({ json: [] }));
      return withAnswers({ '/printers/setup': setup }, '/devices/new/printers')(page);
    },
    run: async (page, { t }) => {
      await page.getByRole('button', { name: t('Mein Drucker ist nicht dabei', 'My printer is not listed') }).click();
      await page.locator(cy('printers-brand-moonraker')).waitFor();
    },
    clip: 'main',
    padding: 0,
    maxHeight: 460,
  },
  {
    name: 'printers-machine',
    path: withAnswers({ '/printers/resources/1': atWork }, '/resources/1'),
    run: (page) => page.locator(cy('printers-card')).waitFor(),
    clip: tile,
    padding: 6,
  },
  ...['filament', 'heat', 'move'].map((screen) => ({
    name: `printers-${screen}`,
    path: withAnswers({ '/printers/resources/1': withChanger }, '/resources/1'),
    run: async (page) => {
      await page.locator(cy(`printers-screen-${screen}`)).click();
      if (screen === 'move') await page.locator(cy('printers-move-unlock')).click();
    },
    clip: tile,
    padding: 6,
  })),
];
