import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { packCanvas } from '../../../api/src/resources/forms/reader-ui.canvas';
import { validatePluginScreen } from '../../../api/src/resources/forms/reader-ui-screen.validation';
import { PrinterFailure } from '../backend/control/failure';
import { failureLine, type Lang } from '../backend/reader/texts';
import {
  changing,
  crowded,
  drying,
  homing,
  needsHelp,
  pausedForChange,
  printing,
  sample,
  twoUnits,
  type MachineView,
} from '../backend/reader/tile/samples.test-utils';
import type { Page, TileState } from '../backend/reader/tile/state';
import { tileScreen } from '../backend/reader/tile/tile-screen';

/** The firmware's own tests draw these files. `UPDATE_READER_FIXTURES=1` writes them anew. */
const FIXTURES = join(__dirname, '../../../attractap/firmware/tests/ui-fixtures/screens');

/** As long as most of what Bambu Lab says about an error. */
const LONG_FAULT = {
  en: 'The heatbed temperature is abnormal; the sensor may have an open circuit, or the heating module is damaged. Please turn off the printer. (0300-0100-0001-0007)',
  de: 'Die Temperatur des Heizbetts ist ungewöhnlich; der Sensor ist möglicherweise unterbrochen oder das Heizmodul beschädigt. Bitte schalten Sie den Drucker aus. (0300-0100-0001-0007)',
};
const LONG_REFUSAL = new PrinterFailure('rejected_because', { text: LONG_FAULT, code: '0300-8004' });

const PAGES: [name: string, page: Page, view: MachineView, state?: TileState][] = [
  ['print', 'print', sample()],
  ['printing', 'print', printing()],
  ['printing-paused', 'print', pausedForChange()],
  ['print-busy', 'print', changing()],
  ['print-unconfirmed', 'print', sample({ starting: 'unconfirmed' })],
  ['print-fault', 'print', sample({ faults: [{ severity: 'serious', text: LONG_FAULT, url: undefined }] })],
  ['offline', 'print', sample({ online: false })],
  ['filament', 'filament', sample()],
  ['filament-two', 'filament', twoUnits()],
  ['filament-change', 'filament', changing()],
  ['filament-help', 'filament', needsHelp()],
  [
    'filament-help-there',
    'filament',
    sample({ ...needsHelp(), capabilities: sample().capabilities.filter((name) => name !== 'filament-retry') }),
  ],
  ['filament-drying', 'filament', drying()],
  ['filament-printing', 'filament', printing()],
  [
    'filament-single',
    'filament',
    sample({ materials: [], filament: { operation: null, problem: null, changers: [] } }),
  ],
  [
    'filament-by-hand',
    'filament',
    sample({
      materials: [],
      filament: { operation: null, problem: null, changers: [] },
      capabilities: ['nozzle-heat', 'bed-heat', 'extrude', 'move'],
    }),
  ],
  ['edit', 'edit', sample(), { slot: 0 }],
  [
    'edit-color',
    'edit',
    sample({ materials: [{ ...sample().materials[0], type: null }] }),
    { slot: 0, color: '#ffffff' },
  ],
  ['edit-tag', 'edit', sample(), { slot: 1 }],
  ['dry', 'dry', sample(), { changer: 0 }],
  ['heat', 'heat', sample()],
  ['heat-drying', 'heat', drying()],
  ['move-locked', 'move', sample()],
  ['move', 'move', sample(), { clear: true }],
  ['move-homing', 'move', homing(), { clear: true }],
  ['move-unknown', 'move', sample({ bedAxis: null }), { clear: true }],
  [
    'refused',
    'filament',
    sample(),
    { notice: { at: 0, text: 'The printer refused this. Check what its own screen says.' } },
  ],
  ['refused-long', 'filament', sample(), { notice: { at: 0, text: failureLine(LONG_REFUSAL, 'de') } }],
];
const LANGS: Lang[] = ['en', 'de'];

function wire(page: Page, view: MachineView, lang: Lang, state: TileState = {}) {
  const screen = tileScreen(page, { lang, view, state });
  return validatePluginScreen({ ...screen, body: packCanvas(screen.body as never) });
}

describe('the drawn pages of the printer tile', () => {
  it.each(PAGES.flatMap((page) => LANGS.map((lang) => [`printer-${page[0]}-${lang}`, lang, page] as const)))(
    'the host takes %s, and the firmware draws the same',
    (name, lang, [, page, view, state]) => {
      const checked = wire(page, view, lang, state);
      expect(checked).toEqual(expect.objectContaining({ ok: true }));
      if (!checked.ok) return;
      const fixture = {
        name,
        kind: 'screen',
        verdict: 'accept',
        note: 'Written by reader-pages.spec.ts of the 3D Printers plugin.',
        payload: {
          screenId: 'scrAAAAAAAAAAAAAAAAAAA',
          revision: 1,
          resourceId: 1,
          owner: 'printers',
          cardSessionId: 'cs-1',
          serverNowMs: 1797340320000,
          ...(checked.value.back ? { back: checked.value.back } : {}),
          ...checked.value.content,
        },
      };
      const file = join(FIXTURES, `${name}.json`);
      if (process.env['UPDATE_READER_FIXTURES']) {
        mkdirSync(FIXTURES, { recursive: true });
        writeFileSync(file, `${JSON.stringify(fixture, null, 2)}\n`);
      }
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(JSON.parse(JSON.stringify(fixture)));
    },
  );

  // A host that refuses a page closes the tile, just when somebody should read what went wrong.
  it.each(LANGS)('the host takes the fullest pages with a long notice as well: %s', (lang) => {
    const state = { notice: { at: 0, text: failureLine(LONG_REFUSAL, 'de') }, clear: true, slot: 3, changer: 1 };
    const full = crowded();
    const idle = { ...full, filament: { ...full.filament, operation: null } };
    const asking = {
      ...full,
      filament: { ...full.filament, ...needsHelp().filament, changers: full.filament.changers },
    };
    const paused = { ...full, state: 'paused' as const };
    for (const view of [full, idle, asking, paused])
      for (const page of ['print', 'filament', 'edit', 'dry', 'heat', 'move'] as const)
        for (const kept of [state, { ...state, notice: undefined }])
          expect({ page, ...wire(page, view, lang, kept) }).toEqual(expect.objectContaining({ page, ok: true }));
  });
});
