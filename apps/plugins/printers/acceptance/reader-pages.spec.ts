import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { packCanvas } from '../../../api/src/resources/forms/reader-ui.canvas';
import { validatePluginScreen } from '../../../api/src/resources/forms/reader-ui-screen.validation';
import type { Lang } from '../backend/reader/texts';
import {
  changing,
  needsHelp,
  printing,
  sample,
  twoUnits,
  type MachineView,
} from '../backend/reader/tile/samples.test-utils';
import type { Page, TileState } from '../backend/reader/tile/state';
import { tileScreen } from '../backend/reader/tile/tile-screen';

/** The firmware's own tests draw these files. `UPDATE_READER_FIXTURES=1` writes them anew. */
const FIXTURES = join(__dirname, '../../../attractap/firmware/tests/ui-fixtures/screens');

const PAGES: [name: string, page: Page, view: MachineView, state?: TileState][] = [
  ['print', 'print', sample()],
  ['printing', 'print', printing()],
  ['print-busy', 'print', changing()],
  ['offline', 'print', sample({ online: false })],
  ['filament', 'filament', sample()],
  ['filament-two', 'filament', twoUnits()],
  ['filament-change', 'filament', changing()],
  ['filament-help', 'filament', needsHelp()],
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
  ['edit-tag', 'edit', sample(), { slot: 1 }],
  ['dry', 'dry', sample(), { changer: 0 }],
  ['heat', 'heat', sample()],
  ['move-locked', 'move', sample()],
  ['move', 'move', sample(), { clear: true }],
  [
    'refused',
    'filament',
    sample(),
    { notice: { at: 0, text: 'The printer refused this. Check what its own screen says.' } },
  ],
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
});
