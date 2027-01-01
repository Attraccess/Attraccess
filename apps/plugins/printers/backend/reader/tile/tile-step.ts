// What a tap on a page of the printer tile means: commands for the printer, and the page after them. The rights and the
// rules are checked where every command is, see `PrinterControl.operate`.
import { READER_UI_BACK_ACTION } from '@attraccess/plugins-backend-sdk';
import { FILAMENTS } from '../../../shared/filament/filaments';
import { DRY_HOURS, dryingFor, type Heater } from '../../../shared/filament/limits';
import type { MachineView } from '../../api/views';
import type { Operation } from '../../control/operations';
import { changeOfSlot } from './edit-page';
import { shownUnit } from './filament-page';
import { nextTarget, presetOperations } from './heat-page';
import { isUnlocked, moveOperation } from './move-page';
import type { Page, TileState } from './state';
import type { Lang } from '../texts';

export interface TileStep {
  page: Page;
  state: TileState;
  operations: Operation[];
}

export interface TileTap {
  action: string;
  value: number | undefined;
  page: Page;
  state: TileState;
  view: MachineView;
  lang: Lang;
  now: number;
}

const go = (page: Page, state: TileState = {}, ...operations: Operation[]): TileStep => ({ page, state, operations });

function opens({ action, value, state, page, view, lang }: TileTap): TileStep | null {
  switch (action) {
    case 'tab-print':
      return go('print');
    case 'tab-filament':
      return go('filament');
    case 'tab-heat':
      return go('heat');
    case 'tab-move':
      return go('move');
    case READER_UI_BACK_ACTION:
      return go('filament', { unit: state.unit });
    case 'notice':
      return go(page, { ...state, notice: undefined });
    case 'unit':
      return go('filament', { unit: shownUnit({ view, state, lang }).units[value ?? 0]?.key });
    case 'edit':
      return go('edit', { unit: state.unit, slot: value });
    case 'dry-open':
      return go('dry', { unit: state.unit, changer: value });
    default:
      return null;
  }
}

/** While a spool is edited or drying is set, nothing is sent before the last button. */
function chooses({ action, value = 0, state, page, view }: TileTap): TileStep | null {
  const changer = view.filament.changers.find((item) => item.id === state.changer);
  switch (action) {
    case 'material':
      return go(page, { ...state, material: FILAMENTS[value]?.name });
    case 'materials':
      return go(page, { ...state, list: value });
    case 'color':
      return go(page, { ...state, color: `#${value.toString(16).padStart(6, '0')}` });
    case 'celsius':
      return go(
        page,
        changer ? { ...state, celsius: dryingFor(changer, view.materials, state).celsius + value } : state,
      );
    case 'hours': {
      const hours = changer ? dryingFor(changer, view.materials, state).hours + value : DRY_HOURS.default;
      return go(page, { ...state, hours });
    }
    default:
      return null;
  }
}

function filamentCommand({ action, value, state, view, now }: TileTap): TileStep | null {
  const sent: TileState = { unit: state.unit, sentAt: now };
  const slot = view.materials.find((item) => item.slot === state.slot);
  const changer = view.filament.changers.find((item) => item.id === state.changer);
  switch (action) {
    case 'load':
      return go('filament', sent, { type: 'load', slot: value ?? null });
    case 'unload':
    case 'retry':
    case 'done':
    case 'abort':
      return go('filament', sent, { type: action });
    case 'rfid':
      return slot ? go('filament', sent, { type: 'rfid', slot: slot.slot }) : go('filament');
    case 'save': {
      const change = slot && changeOfSlot(slot, state);
      return go('filament', { unit: state.unit }, ...(change ? [change] : []));
    }
    case 'dry': {
      if (!changer) return go('filament');
      const { celsius, hours } = dryingFor(changer, view.materials, state);
      return go('filament', sent, { type: 'dry', changer: changer.id, temperature: celsius, hours });
    }
    case 'dry-stop':
      return changer ? go('filament', sent, { type: 'dry-stop', changer: changer.id }) : go('filament');
    default:
      return null;
  }
}

function heatCommand({ action, value = 0, state, view, now }: TileTap): TileStep | null {
  const heat = (operations: Operation[]): TileStep => {
    const to: Partial<Record<Heater, number>> = { ...state.asked?.to };
    for (const item of operations) if (item.type === 'temperature') to[item.heater] = item.celsius;
    return go('heat', { asked: { at: now, to } }, ...operations);
  };
  switch (action) {
    case 'preset':
      return heat(presetOperations(view, value));
    case 'nozzle':
    case 'bed':
      return heat([{ type: 'temperature', heater: action, celsius: nextTarget(view, state, action, value) }]);
    case 'push':
      return go('heat', state, { type: 'extrude', millimetres: value });
    default:
      return null;
  }
}

function moveCommand({ action, value = 0, state, page, view }: TileTap): TileStep | null {
  switch (action) {
    case 'unlock':
      return go('move', { clear: true });
    case 'lock':
      return go('move');
  }
  const operation: Operation | null =
    action === 'home'
      ? { type: 'home' }
      : action.startsWith('mv-')
        ? moveOperation(view, action.slice(3), value)
        : null;
  if (!operation) return null;
  // Only the page that was unlocked moves anything.
  if (page !== 'move' || !isUnlocked(view, state)) return go('move');
  return go('move', { clear: true }, operation);
}

/** Null: the tap belongs to the print itself, such as choosing a file. */
export const tileStep = (tap: TileTap): TileStep | null =>
  opens(tap) ?? chooses(tap) ?? filamentCommand(tap) ?? heatCommand(tap) ?? moveCommand(tap);
