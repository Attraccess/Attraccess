// Target temperatures of nozzle and bed, for a material or by hand, and pushing filament.
import {
  HEATERS,
  HEAT_PRESETS,
  heatRange,
  mayHeat,
  MIN_EXTRUDE_CELSIUS,
  type Heater,
} from '../../../shared/filament/limits';
import { canHandle, isChanging, isReady } from '../../../shared/machine/canHandle';
import type { MachineView } from '../../api/views';
import type { Operation } from '../../control/operations';
import { text, type Lang } from '../texts';
import { button, columns, icon, label, stepper, WIDTH, type Shapes } from './draw';
import type { TileState, TileView } from './state';

export const HEAT_STEP = 5;
const WARM_CELSIUS = 50;
const PUSH_LENGTHS = [-50, -10, 10, 50];
const OFF = { name: null, nozzle: 0, bed: 0 };
const PRESETS = [...HEAT_PRESETS, OFF];

const heatersOf = (view: MachineView): Heater[] =>
  HEATERS.filter((heater) => view.capabilities.includes(`${heater}-heat`));

/** The target as last asked for here; the printer reports it a moment later. */
export const targetOf = (view: MachineView, state: TileState, heater: Heater): number =>
  state.asked?.to[heater] ?? Math.round(view.temperatures?.[`${heater}Target`] ?? 0);

/** From off to the lowest temperature, and from there back to off. */
export function nextTarget(view: MachineView, state: TileState, heater: Heater, change: number): number {
  const { min, max } = heatRange(heater, view.maxTemperatures[heater]);
  const next = targetOf(view, state, heater) + change;
  if (next >= min) return Math.min(next, max);
  return change > 0 ? min : 0;
}

/** What a preset sets here, the one after the last switches off; nothing when the printer does not get that hot. */
export function presetOperations(view: MachineView, index: number): Operation[] {
  const preset = PRESETS[index] ?? OFF;
  const heaters = heatersOf(view);
  if (!heaters.every((heater) => mayHeat(heater, preset[heater], view.maxTemperatures[heater]))) return [];
  return heaters.map((heater) => ({ type: 'temperature', heater, celsius: preset[heater] }));
}

function heaterRow(lang: Lang, { view, state }: TileView, heater: Heater, top: number, mayChange: boolean): Shapes {
  const now = view.temperatures?.[heater] ?? null;
  const target = targetOf(view, state, heater);
  return [
    icon(0, top + 4, 24, heater === 'bed' ? 'bed' : 'nozzle'),
    label([32, top, 168, 32], text(lang, `${heater}Name`), { align: 'left' }),
    label([0, top + 32, 200, 30], now === null ? '-' : `${Math.round(now)} °C`, {
      style: 'large',
      align: 'left',
      color: (now ?? 0) > WARM_CELSIUS ? 'warning' : 'text',
    }),
    ...stepper([212, top, WIDTH - 212, 60], target ? `${target} °C` : text(lang, 'off'), {
      id: heater,
      step: HEAT_STEP,
      mayLess: mayChange && target > 0,
      mayMore: mayChange && target < heatRange(heater, view.maxTemperatures[heater]).max,
    }),
  ];
}

export function heatPage(tile: TileView): Shapes {
  const { lang, view, state } = tile;
  const heaters = heatersOf(view);
  // The printer sets the nozzle itself during a change of filament.
  const mayChange = canHandle(view) && !isChanging(view);
  const places = columns(PRESETS.length, [0, 0, WIDTH, 56]);
  const extrudes = view.capabilities.includes('extrude');
  const cold = extrudes && (view.temperatures?.nozzle ?? 0) < MIN_EXTRUDE_CELSIUS;
  const note = isChanging(view)
    ? view.filament.problem
      ? 'helpFirst'
      : 'changing'
    : !canHandle(view)
      ? 'heatNotNow'
      : cold
        ? 'cold'
        : heaters.length
          ? 'staysOn'
          : null;
  return [
    ...(heaters.length
      ? PRESETS.map((preset, index) =>
          button(places[index], preset.name ?? text(lang, 'off'), {
            id: 'preset',
            value: index,
            primary: heaters.every((heater) => targetOf(view, state, heater) === preset[heater]),
            disabled: !mayChange || !presetOperations(view, index).length,
          }),
        )
      : []),
    ...heaters.flatMap((heater, at) => heaterRow(lang, tile, heater, 74 + at * 76, mayChange)),
    ...(extrudes
      ? [
          label([0, 232, 128, 56], text(lang, 'pushFilament'), { align: 'left', wrap: true }),
          ...columns(PUSH_LENGTHS.length, [136, 232, WIDTH - 136, 56], 6).map((box, at) => {
            const length = PUSH_LENGTHS[at];
            return button(box, `${length > 0 ? '+' : ''}${length}`, {
              id: 'push',
              value: length,
              disabled: cold || !isReady(view),
            });
          }),
        ]
      : []),
    ...(note
      ? [
          label([0, 294, WIDTH, 50], text(lang, note, { min: MIN_EXTRUDE_CELSIUS }), {
            style: 'small',
            align: 'left',
            wrap: true,
            color: 'muted',
          }),
        ]
      : []),
  ];
}
