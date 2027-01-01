// The spools, the way of the filament into the print head, and the bar about what is loaded.
import { moveOf } from '../../../shared/filament/change';
import { isExternalSlot, isFilled, layoutOf, lineOffset, slotLabel } from '../../../shared/filament/layout';
import { isReady } from '../../../shared/machine/canHandle';
import type { MachineView } from '../../api/views';
import type { MaterialSlot } from '../../drivers/contract';
import { text } from '../texts';
import { area, button, colorOf, dot, label, WIDTH, type Box, type Shapes } from './draw';
import { barTop, isInTheWay, loadedBar, NOZZLE_X } from './loaded-bar';
import type { TileView } from './state';
import { amountLeft } from './words';

const HEADER = 44;
const CELL_TOP = 48;
const SPOOL = 54;
const LOAD = { top: 166, height: 54 };
/** The narrowest button that shows the name of a changer; without that room, arrows go from one to the next. */
const SWITCH_WIDTH = 52;

const layout = ({ materials, filament }: MachineView) => layoutOf(materials, filament.changers);

/** The changer that shows: the chosen one, else the one in use. */
export function shownUnit({ view, state }: TileView) {
  const { units } = layout(view);
  const at = units.findIndex(({ key }) => key === state.unit);
  const used = units.findIndex(({ slots }) => slots.some((slot) => slot.active));
  return { units, at: Math.max(0, at >= 0 ? at : used) };
}

function unitHeader(tile: TileView, width: number): Shapes {
  const { lang, view, state } = tile;
  const { units, at } = shownUnit(tile);
  const { changer, label: name } = units[at];
  const drying = changer?.drying;
  const mayDry = !!drying && view.rights.control && view.controllable && view.capabilities.includes('drying');
  const dryLeft = mayDry ? width - 92 : width;
  const humidity = changer?.humidityPercent;
  const airLeft = typeof humidity === 'number' ? dryLeft - 74 : dryLeft;
  const each = Math.min(84, Math.floor((airLeft - 8) / units.length));
  const shapes: Shapes = [];
  if (units.length === 1)
    shapes.push(label([10, 2, airLeft - 14, HEADER - 2], changer?.name ?? text(lang, 'changer'), { align: 'left' }));
  else if (each >= SWITCH_WIDTH)
    units.forEach((unit, index) => {
      const box: Box = [4 + index * each, 4, each - 4, HEADER - 4];
      // The area and its name apart: a filled box keeps its text away from the edge, and here is no room for that.
      if (index === at) shapes.push(area(box, { fill: 'primary-soft' }), label(box, unit.label, { style: 'small' }));
      else shapes.push({ box, text: unit.label, style: 'small', id: 'unit', value: index });
      const used = unit.slots.find((slot) => slot.active);
      if (used) shapes.push(dot(box[0] + box[2] - 11, 5, 10, used.color));
    });
  else
    shapes.push(
      { box: [0, 0, 44, HEADER], symbol: 'back', id: 'unit', value: (at + units.length - 1) % units.length },
      label([44, 0, 88, HEADER], `${name} (${at + 1}/${units.length})`, { style: 'small' }),
      button([134, 4, 46, HEADER - 4], '>', { id: 'unit', value: (at + 1) % units.length }),
    );
  if (typeof humidity === 'number')
    shapes.push(
      label([airLeft, 2, 72, HEADER - 2], `${Math.round(humidity)} %`, {
        style: 'small',
        color: 'muted',
        symbol: 'drop',
      }),
    );
  if (mayDry && changer)
    shapes.push(
      button([dryLeft, 4, 88, HEADER - 4], text(lang, drying.active ? 'dryingNow' : 'dry'), {
        id: 'dry-open',
        value: changer.id,
        primary: drying.active,
        disabled: !drying.active && (!isReady(view) || !!state.sentAt),
      }),
    );
  return shapes;
}

/** One spool: a tap anywhere on it opens its settings; the button under it loads it. */
function spool({ lang, view, state }: TileView, slot: MaterialSlot, middle: number, width: number): Shapes {
  const { capabilities, rights, controllable, filament } = view;
  const external = isExternalSlot(slot);
  const filled = isFilled(slot);
  const inCharge = rights.control && controllable;
  const usable = inCharge && (filled || external);
  const mayEdit = usable && (capabilities.includes('slot-settings') || capabilities.includes('rfid'));
  const disabled = !isReady(view) || !!state.sentAt;
  const moves = moveOf(slot, filament.operation, view.materials);
  const left = Math.round(middle - width / 2);
  const line = (top: number, height: number): Box => [left + 1, top, width - 2, height];
  const amount = amountLeft(lang, slot);
  const shapes: Shapes = [
    {
      // As high above as below the spool, which is drawn in the middle.
      box: [left, CELL_TOP, width, 2 * 22 + SPOOL],
      symbol: filled ? 'spool' : 'spool-empty',
      color: colorOf(slot.color),
      level: Math.round(slot.remainingPercent ?? 70),
      ...(mayEdit && !disabled ? { id: 'edit', value: slot.slot } : {}),
    },
    label(line(CELL_TOP, 20), slotLabel(slot), { style: 'small' }),
    label(
      line(CELL_TOP + 22 + SPOOL + 2, 20),
      slot.type ?? text(lang, filled ? 'unknownShort' : external ? 'notSet' : 'empty'),
    ),
  ];
  if (mayEdit)
    shapes.push({
      box: [Math.round(middle) + 12, CELL_TOP + 16, 28, 28],
      radius: 14,
      fill: 'surface',
      border: 'border',
      symbol: 'pencil',
      color: 'on-primary-soft',
      disabled,
    });
  if (amount) shapes.push(label(line(CELL_TOP + 22 + SPOOL + 22, 18), amount, { style: 'small', color: 'muted' }));
  if (isInTheWay(view)) return shapes;
  const place: Box = [left + 5, LOAD.top, width - 12, LOAD.height];
  if (moves || slot.active)
    shapes.push(
      label(place, text(lang, moves === 'unload' ? 'unloadingNow' : moves ? 'loadingNow' : 'loaded'), {
        style: 'small',
        color: 'on-primary-soft',
      }),
    );
  else if (usable && capabilities.includes('load'))
    shapes.push(button(place, text(lang, 'load'), { id: 'load', value: slot.slot, disabled }));
  return shapes;
}

/** From every filled slot down into the nozzle; the one in use in the colour of its filament. */
function lines(view: MachineView, ways: { slot: MaterialSlot | null; x: number }[], from: number): Shapes {
  const { operation } = view.filament;
  const isMoving = !!operation && !['reading', 'homing'].includes(operation.step);
  const moving = isMoving ? operation.slot : null;
  const to = barTop(view);
  const bend = Math.round((from + to) / 2);
  const way = (x: number) => [x, from, x, bend, NOZZLE_X, bend, NOZZLE_X, to];
  const lit = ways.filter(({ slot }) => slot && (moving !== null ? slot.slot === moving : slot.active));
  return [
    ...ways.map(({ x }) => ({ line: way(x), color: 'border', width: 2 }) as const),
    ...lit.flatMap(({ slot, x }) => [
      { line: way(x), color: 'muted', width: 7 } as const,
      { line: way(x), color: colorOf(slot?.color ?? null), width: 5 } as const,
    ]),
  ];
}

/** A printer that cannot load filament by itself: how to do it by hand. */
function byHand({ lang, view }: TileView): Shapes {
  const toHeat = ['nozzle-heat', 'extrude'].some((name) => (view.capabilities as string[]).includes(name));
  return [
    label([0, 8, WIDTH, 24], text(lang, 'manualIn'), { align: 'left' }),
    label([0, 36, WIDTH, 92], text(lang, 'manualInSteps'), { align: 'left', wrap: true, color: 'muted' }),
    label([0, 140, WIDTH, 24], text(lang, 'manualOut'), { align: 'left' }),
    label([0, 168, WIDTH, 92], text(lang, 'manualOutSteps'), { align: 'left', wrap: true, color: 'muted' }),
    ...(toHeat ? [button([0, 278, WIDTH, 60], text(lang, 'toHeat'), { id: 'tab-heat', symbol: 'heat' })] : []),
  ];
}

/** The one spool of a printer that loads filament but tells nothing about it. */
function unknownSpool({ lang, view, state }: TileView): Shapes {
  return [
    { box: [WIDTH / 2 - 50, CELL_TOP, 100, 98], symbol: 'spool', color: 'muted' },
    button([WIDTH / 2 - 60, LOAD.top, 120, LOAD.height], text(lang, 'load'), {
      id: 'load',
      disabled: !isReady(view) || !!state.sentAt || !view.rights.control,
    }),
  ];
}

export function filamentPage(tile: TileView): Shapes {
  const { view, lang } = tile;
  const { units, external } = layout(view);
  if (!view.materials.length && !view.capabilities.includes('load')) return byHand(tile);
  // Down to under the buttons, or under the words while those give their place to a problem.
  const bottom = isInTheWay(view) ? 168 : LOAD.top + LOAD.height + 6;
  if (!units.length) {
    const middle = WIDTH / 2;
    return [
      ...lines(view, [{ slot: external, x: middle }], bottom),
      ...(external ? spool(tile, external, middle, 110) : unknownSpool(tile)),
      ...loadedBar(tile),
    ];
  }
  const { at } = shownUnit(tile);
  const unit = units[at];
  const frame = external ? Math.round((WIDTH * 4) / 5) - 2 : WIDTH;
  const cell = Math.floor(WIDTH / (external ? 5 : 4)) - 2;
  const placed = unit.slots.map((slot, index) => ({
    slot,
    x: Math.round(lineOffset(index, unit.slots.length, !!external) * WIDTH),
  }));
  const holder = external ? [{ slot: external, x: Math.round(WIDTH * 0.9) }] : [];
  const all = [...placed, ...holder];
  return [
    ...lines(
      view,
      all.filter(({ slot }) => isFilled(slot) || moveOf(slot, view.filament.operation, view.materials)),
      bottom,
    ),
    { box: [0, 0, frame, bottom], border: 'border', fill: 'background' },
    ...unitHeader(tile, frame - 4),
    ...(external
      ? [
          label([frame + 2, 2, WIDTH - frame - 2, HEADER - 2], text(lang, 'external'), {
            style: 'small',
            color: 'muted',
          }),
        ]
      : []),
    ...all.flatMap(({ slot, x }) => spool(tile, slot, x, cell)),
    ...loadedBar(tile),
  ];
}
