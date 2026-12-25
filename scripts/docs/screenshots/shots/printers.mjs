// 3D Printers: the demo has no printers, so these shots answer the plugin's reads with a made-up one. Start the instance
// with the printers plugin as well.
import { withAnswers } from '../answers.mjs';

const cy = (name) => `[data-cy="${name}"]`;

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
  temperatures: { nozzle: 215, bed: 60, chamber: null },
  light: true,
  materials: [],
  usedGrams: 21,
  estimated: true,
  faults: [],
});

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
    path: withAnswers({ '/printers/resources/1': machine }, '/resources/1'),
    run: (page) => page.locator(cy('printers-card')).waitFor(),
    clip: cy('printers-card'),
    padding: 6,
  },
];
