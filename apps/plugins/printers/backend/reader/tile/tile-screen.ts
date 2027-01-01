// A page of the printer tile with its frame: the name and state of the printer above, the tabs below.
import type { ReaderUiScreen, ReaderUiSymbol, ReaderUiTabs } from '@attraccess/plugins-backend-sdk';
import { isReady, screensOf, workOf, type TileScreen } from '../../../shared/machine/canHandle';
import type { MachineView } from '../../api/views';
import { stateText, text, workText, type Lang, type TextKey } from '../texts';
import { dryPage } from './dry-page';
import { editPage } from './edit-page';
import { filamentPage } from './filament-page';
import { heatPage } from './heat-page';
import { isUnlocked, movePage } from './move-page';
import { HEIGHT, label, WIDTH, type Shapes } from './draw';
import { printPage } from './print-page';
import { keyOf, type Page, type TileState, type TileView } from './state';

const SYMBOLS: Record<TileScreen, ReaderUiSymbol> = {
  print: 'print',
  filament: 'filament',
  heat: 'heat',
  move: 'move',
};
const TAB_OF: Partial<Record<Page, TileScreen>> = { edit: 'filament', dry: 'filament' };

type Status = NonNullable<ReaderUiTabs['status']>;

function statusOf(lang: Lang, view: MachineView): Status {
  const { online, state } = view;
  const work = workOf(view);
  if (work) return { text: workText(lang, work), tone: work === 'needsHelp' ? 'warning' : 'primary' };
  const tone = !online ? undefined : state === 'error' || state === 'failed' ? 'danger' : TONES[state ?? 'idle'];
  return { text: shortState(lang, view), ...(tone ? { tone } : {}) };
}

const TONES: Record<string, Status['tone']> = {
  idle: 'success',
  finished: 'success',
  printing: 'primary',
  preparing: 'primary',
  paused: 'warning',
};

/** `Print finished` is too long beside a name. */
function shortState(lang: Lang, { online, state }: MachineView): string {
  if (online && (state === 'finished' || state === 'cancelled' || state === 'failed'))
    return text(lang, `${state}Short` as TextKey);
  return stateText(lang, state, online);
}

/** What was tapped may be gone by now: the spool taken out, the right withdrawn, the printer at work. */
export function reachable(page: Page, { view, state }: TileView): Page {
  const offered = screensOf(view);
  const tab = TAB_OF[page] ?? (page as TileScreen);
  if (!offered.includes(tab)) return 'print';
  if (page === 'edit')
    return isReady(view) && view.materials.some((slot) => slot.slot === state.slot) ? 'edit' : 'filament';
  if (page === 'dry')
    return view.filament.changers.some((changer) => changer.id === state.changer) ? 'dry' : 'filament';
  return page;
}

function shapesOf(page: Page, tile: TileView): Shapes {
  const { view, state } = tile;
  switch (page) {
    case 'print':
      return printPage(tile);
    case 'heat':
      return heatPage(tile);
    case 'move':
      return movePage(tile);
    case 'edit': {
      const slot = view.materials.find((item) => item.slot === state.slot);
      return slot ? editPage(tile, slot) : filamentPage(tile);
    }
    case 'dry': {
      const changer = view.filament.changers.find((item) => item.id === state.changer);
      return changer ? dryPage(tile, changer) : filamentPage(tile);
    }
    case 'filament':
      return filamentPage(tile);
  }
}

const NOTICE_TOP = HEIGHT - 84;

/** Why something did not work, over the lower part of the page until it is tapped or some time has passed. */
const withNotice = (shapes: Shapes, { notice }: TileState): Shapes =>
  notice
    ? [
        // What lies under it cannot be seen or tapped, and the host takes only so much for one page.
        ...shapes.filter((shape) => !('box' in shape) || shape.box[1] < NOTICE_TOP),
        { box: [0, NOTICE_TOP, WIDTH, 84], fill: 'danger-soft', border: 'danger', id: 'notice' },
        label([12, NOTICE_TOP + 4, WIDTH - 24, 76], notice.text, { align: 'left', wrap: true }),
      ]
    : shapes;

export function tileScreen(wanted: Page, tile: TileView): ReaderUiScreen {
  const { lang, view } = tile;
  const page = reachable(wanted, tile);
  const tab = TAB_OF[page] ?? (page as TileScreen);
  const state: TileState = {
    ...tile.state,
    clear: page === 'move' && isUnlocked(view, tile.state) ? true : undefined,
    sentAt: view.filament.operation || view.filament.problem ? undefined : tile.state.sentAt,
  };
  const shown = { ...tile, state };
  const light = view.rights.control && view.online && view.capabilities.includes('light') && view.light !== null;
  return {
    key: keyOf(page),
    title: view.name.slice(0, 40),
    status: statusOf(lang, view),
    ...(light ? { headerButton: { id: 'light', symbol: 'light', selected: !!view.light } } : {}),
    tabs: screensOf(view).map((name) => ({
      id: `tab-${name}`,
      text: text(lang, `tab-${name}`),
      symbol: SYMBOLS[name],
      selected: name === tab,
      attention: name === 'filament' && !!view.filament.problem,
    })),
    body: { t: 'canvas', shapes: withNotice(shapesOf(page, shown), state) },
    ...(page === 'edit' || page === 'dry' ? { back: 'action' as const } : {}),
    state,
  };
}
