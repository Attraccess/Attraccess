// Filament, movement and heat at the reader: what a tap means, and which screen comes next. The rights and the rules
// are checked where every command is, see `PrinterControl.operate`.
import { READER_UI_BACK_ACTION, type ReaderUiNode, type ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import { COMMON_COLORS, FILAMENTS } from '../../shared/filament/filaments';
import { AXES, HEAT_STEP, type Heater } from '../../shared/filament/limits';
import type { Operation } from '../control/operations';
import type { MaterialSlot, PrinterSnapshot } from '../drivers/contract';
import {
  colorsScreen,
  dryerScreen,
  dryOperation,
  filamentScreen,
  materialsScreen,
  settingsOf,
  slotScreen,
} from './filament-screens';
import {
  amountOf,
  extrudeScreen,
  heatScreen,
  machineScreen,
  moveScreen,
  nextTarget,
  presetOperations,
  stepOf,
  targetOf,
} from './machine-screens';
import type { Lang } from './texts';

const SCREENS = ['filament', 'slot', 'materials', 'colors', 'dryer', 'machine', 'heat', 'extrude', 'move'] as const;
export type HandlingKey = (typeof SCREENS)[number];

/** Kept by the host while a screen is open. */
export interface HandlingState {
  /** Page of the slots. */
  page?: number;
  slot?: number;
  /** Page of the materials. */
  list?: number;
  changer?: number;
  /** Temperatures asked for here that the printer may not report yet. */
  asked?: Partial<Record<Heater, number>>;
  amount?: number;
  /** Somebody looked that nothing is in the way. Gone when the screen is left. */
  clear?: boolean;
  step?: number;
}

export interface HandlingView {
  lang: Lang;
  snapshot: PrinterSnapshot;
  state: HandlingState;
  notice: ReaderUiNode[];
}

/** What a tap asks for: commands for the printer and the screen after them. */
export interface HandlingStep {
  operations: Operation[];
  key: HandlingKey;
  state: HandlingState;
}

export interface Tap {
  action: string;
  value: number;
  /** The open screen. */
  key: string | null;
  state: HandlingState;
}

/** Where Back leads; null: to the start screen. */
const PARENT: Record<HandlingKey, HandlingKey | null> = {
  filament: null,
  slot: 'filament',
  materials: 'slot',
  colors: 'slot',
  dryer: 'filament',
  machine: null,
  heat: 'machine',
  extrude: 'machine',
  move: 'machine',
};

const isScreen = (key: string | null): key is HandlingKey => (SCREENS as readonly (string | null)[]).includes(key);

/** What a tap that only opens or changes a screen leaves in its state; null for every other tap. */
function opened({ action, value, state }: Tap): Omit<HandlingStep, 'operations'> | null {
  switch (action) {
    case 'filament':
    case 'machine':
    case 'heat':
    case 'extrude':
    case 'move':
      return { key: action, state: {} };
    case 'slots':
      return { key: 'filament', state: { page: value } };
    case 'slot':
      return { key: 'slot', state: { page: state.page, slot: value } };
    case 'materials':
      return { key: 'materials', state: { ...state, list: value } };
    case 'colors':
      return { key: 'colors', state };
    case 'dryer':
      return { key: 'dryer', state: { page: state.page, changer: value } };
    case 'amount':
      return { key: 'extrude', state: { amount: value } };
    case 'clear':
      return { key: 'move', state: { clear: true } };
    case 'step':
      return { key: 'move', state: { ...state, step: value } };
    default:
      return null;
  }
}

const slotOf = (snapshot: PrinterSnapshot, state: HandlingState): MaterialSlot | undefined =>
  snapshot.materials.find((slot) => slot.slot === state.slot);

/** The commands of the filament screens. */
function filamentStep({ action, value, state }: Tap, snapshot: PrinterSnapshot): HandlingStep | null {
  const slot = slotOf(snapshot, state);
  const then = (key: HandlingKey, ...operations: Operation[]): HandlingStep => ({ operations, key, state });
  const changer = snapshot.filament.changers.find((item) => item.id === state.changer);
  switch (action) {
    case 'load':
      return then('filament', { type: 'load', slot: state.slot ?? null });
    case 'unload':
    case 'retry':
    case 'done':
    case 'abort':
      return then('filament', { type: action });
    case 'rfid':
      return slot ? then('slot', { type: 'rfid', slot: slot.slot }) : then('filament');
    case 'material': {
      const name = FILAMENTS[value]?.name;
      if (!slot || !name) return then('filament');
      return then('slot', { type: 'slot', slot: slot.slot, material: name, color: settingsOf(slot).color });
    }
    case 'color': {
      const color = COMMON_COLORS[value]?.color;
      const material = slot && settingsOf(slot).material;
      if (!slot || !material || !color) return then('filament');
      return then('slot', { type: 'slot', slot: slot.slot, material, color });
    }
    case 'dry':
      return changer ? then('dryer', dryOperation(snapshot, changer)) : then('filament');
    case 'dry-stop':
      return changer ? then('dryer', { type: 'dry-stop', changer: changer.id }) : then('filament');
    default:
      return null;
  }
}

const heatStep = (operations: Operation[], state: HandlingState): HandlingStep => ({
  operations,
  key: 'heat',
  state: {
    asked: operations.reduce(
      (asked, item) => (item.type === 'temperature' ? { ...asked, [item.heater]: item.celsius } : asked),
      state.asked ?? {},
    ),
  },
});

/** The commands of the screens for heat and movement. */
function machineStep({ action, value, key, state }: Tap, snapshot: PrinterSnapshot): HandlingStep | null {
  switch (action) {
    case 'preset':
      return heatStep(presetOperations(snapshot, value), state);
    case 'heat-nozzle':
    case 'heat-bed': {
      const heater = action === 'heat-bed' ? 'bed' : 'nozzle';
      const celsius = nextTarget(snapshot, heater, targetOf(snapshot, state, heater), value ? HEAT_STEP : -HEAT_STEP);
      return heatStep([{ type: 'temperature', heater, celsius }], state);
    }
    case 'push':
    case 'pull': {
      const millimetres = action === 'push' ? amountOf(state) : -amountOf(state);
      return { operations: [{ type: 'extrude', millimetres }], key: 'extrude', state };
    }
    default: {
      const axis = AXES.find((item) => action === `move-${item}`);
      if (!axis && action !== 'home') return null;
      // Only the movement screen that was confirmed moves anything.
      if (key !== 'move' || !state.clear) return { operations: [], key: 'move', state: {} };
      const operation: Operation = axis
        ? { type: 'move', axis, millimetres: value ? stepOf(state) : -stepOf(state) }
        : { type: 'home' };
      return { operations: [operation], key: 'move', state };
    }
  }
}

/** Null: the tap belongs to another part of the tile, or leads back to its start. */
export function handlingStep(tap: Tap, snapshot: PrinterSnapshot): HandlingStep | null {
  if (tap.action === READER_UI_BACK_ACTION || tap.action === 'refresh') {
    if (!isScreen(tap.key)) return null;
    const key = tap.action === 'refresh' ? tap.key : PARENT[tap.key];
    // The printer has reported its targets by now.
    return (
      key && {
        operations: [],
        key,
        state: { ...tap.state, asked: undefined, clear: key === 'move' && tap.state.clear },
      }
    );
  }
  const screen = opened(tap);
  return screen ? { ...screen, operations: [] } : (filamentStep(tap, snapshot) ?? machineStep(tap, snapshot));
}

export function handlingScreen(key: HandlingKey, view: HandlingView): ReaderUiScreen {
  const slot = slotOf(view.snapshot, view.state);
  const changer = view.snapshot.filament.changers.find((item) => item.id === view.state.changer);
  switch (key) {
    case 'slot':
      return slot ? slotScreen(view, slot) : filamentScreen(view);
    case 'materials':
      return slot ? materialsScreen(view, slot) : filamentScreen(view);
    case 'colors':
      return slot ? colorsScreen(view, slot) : filamentScreen(view);
    case 'dryer':
      return changer ? dryerScreen(view, changer) : filamentScreen(view);
    case 'machine':
      return machineScreen(view);
    case 'heat':
      return heatScreen(view);
    case 'extrude':
      return extrudeScreen(view);
    case 'move':
      return moveScreen(view);
    case 'filament':
      return filamentScreen(view);
  }
}
