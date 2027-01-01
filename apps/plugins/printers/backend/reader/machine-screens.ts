// The reader's screens for heat, pushing filament and moving the axes.
import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import {
  AXES,
  EXTRUDE_LENGTHS,
  HEAT_OFF,
  HEAT_PRESETS,
  HEAT_STEP,
  heatRange,
  mayHeat,
  MOVE_STEPS,
  steppedHeat,
  stepsOf,
  type Axis,
  type Heater,
  HEATERS,
} from '../../shared/filament/limits';
import { axisLabels } from '../../shared/machine/axes';
import { isPossible, refusalOf, type Operation } from '../control/operations';
import type { PrinterSnapshot } from '../drivers/contract';
import type { HandlingState, HandlingView } from './handling';
import { button, column, grid, line, row } from './nodes';
import { text, type Lang, type TextKey } from './texts';

const canHeat = ({ capabilities }: PrinterSnapshot, heater: Heater) => capabilities.has(`${heater}-heat`);

export const offersMachine = (snapshot: PrinterSnapshot): boolean =>
  HEATERS.some((heater) => canHeat(snapshot, heater)) ||
  snapshot.capabilities.has('extrude') ||
  snapshot.capabilities.has('move');

export function machineScreen({ lang, snapshot, notice }: HandlingView): ReaderUiScreen {
  const entry = (id: TextKey, shown: boolean) =>
    shown ? [button(id, text(lang, id), 'secondary', { chevron: true })] : [];
  return {
    key: 'machine',
    title: text(lang, 'machine'),
    body: column([
      ...notice,
      ...entry(
        'heat',
        HEATERS.some((heater) => canHeat(snapshot, heater)),
      ),
      ...entry('extrude', snapshot.capabilities.has('extrude')),
      // Not over a print that is only paused.
      ...entry('move', snapshot.capabilities.has('move') && snapshot.state !== 'paused'),
    ]),
    back: 'action',
  };
}

/** The target as last asked for here; the printer reports it a moment later. */
export const targetOf = (snapshot: PrinterSnapshot, state: HandlingState, heater: Heater): number =>
  state.asked?.[heater] ?? Math.round(snapshot.temperatures[`${heater}Target`] ?? 0);

export const nextTarget = (snapshot: PrinterSnapshot, heater: Heater, from: number, change: number): number =>
  steppedHeat(heatRange(heater, snapshot.maxTemperatures[heater]), from, change);

/** What a preset sets here, the one after the last switches off; nothing when the printer does not get that hot. */
export function presetOperations(snapshot: PrinterSnapshot, index: number): Operation[] {
  const preset = HEAT_PRESETS[index] ?? HEAT_OFF;
  const heaters = HEATERS.filter((heater) => canHeat(snapshot, heater));
  if (!heaters.every((heater) => mayHeat(heater, preset[heater], snapshot.maxTemperatures[heater]))) return [];
  return heaters.map((heater) => ({ type: 'temperature', heater, celsius: preset[heater] }));
}

export function heatScreen({ lang, snapshot, state, notice }: HandlingView): ReaderUiScreen {
  const heaters = HEATERS.filter((heater) => canHeat(snapshot, heater));
  const targets = heaters.map((heater) => {
    const now = snapshot.temperatures[heater];
    const target = targetOf(snapshot, state, heater);
    return line(
      text(lang, `${heater}Of`, {
        a: now === null ? '-' : Math.round(now),
        t: target ? `${target} °C` : text(lang, 'off').toLowerCase(),
      }),
    );
  });
  const steps = heaters.map((heater) => {
    const target = targetOf(snapshot, state, heater);
    return row(
      [-HEAT_STEP, HEAT_STEP].map((value) =>
        button(`heat-${heater}`, text(lang, `${heater}Step`, { v: value > 0 ? `+${value}` : value }), 'secondary', {
          // A button carries no negative number.
          value: value > 0 ? 1 : 0,
          disabled: nextTarget(snapshot, heater, target, value) === target,
        }),
      ),
    );
  });
  const presets = [...HEAT_PRESETS.map(({ name }) => name), text(lang, 'off')].map((name, index) =>
    button('preset', name, 'secondary', { value: index, disabled: presetOperations(snapshot, index).length === 0 }),
  );
  return {
    key: 'heat',
    title: text(lang, 'heat'),
    body: column([...notice, ...targets, row(presets), ...steps, line(text(lang, 'staysOn'), 'small')]),
    actions: [button('refresh', text(lang, 'refresh'))],
    back: 'action',
    state: { asked: state.asked },
  };
}

export const amountOf = (state: HandlingState): number =>
  (EXTRUDE_LENGTHS as readonly number[]).includes(state.amount ?? 0) ? (state.amount as number) : EXTRUDE_LENGTHS[0];

export function extrudeScreen({ lang, snapshot, state, notice }: HandlingView): ReaderUiScreen {
  const amount = amountOf(state);
  const nozzle = snapshot.temperatures.nozzle;
  const refused = refusalOf(snapshot, { type: 'extrude', millimetres: amount });
  return {
    key: 'extrude',
    title: text(lang, 'extrude'),
    body: column([
      ...notice,
      ...(nozzle === null ? [] : [line(text(lang, 'nozzle', { a: Math.round(nozzle) }))]),
      ...(refused ? [line(refused[lang])] : []),
      row(
        EXTRUDE_LENGTHS.map((value) =>
          button('amount', `${value} mm`, 'secondary', { value, selected: value === amount }),
        ),
      ),
      row([
        button('push', text(lang, 'push'), 'primary', { disabled: !!refused }),
        button('pull', text(lang, 'pull'), 'secondary', { disabled: !!refused }),
      ]),
    ]),
    actions: [button('refresh', text(lang, 'refresh'))],
    back: 'action',
    state: { amount },
  };
}

export const stepOf = (state: HandlingState): number =>
  (MOVE_STEPS as readonly number[]).includes(state.step ?? 0) ? (state.step as number) : MOVE_STEPS[0];

function axisRow(lang: Lang, snapshot: PrinterSnapshot, axis: Axis, step: number): ReaderUiNode {
  const labels = axisLabels(axis, snapshot.bedAxis);
  const allowed = stepsOf(axis).includes(step) && isPossible(snapshot, { type: 'move', axis, millimetres: step });
  return row(
    labels.map((label, at): ReaderUiButtonNode =>
      button(`move-${axis}`, text(lang, label), 'secondary', { value: at, disabled: !allowed }),
    ),
  );
}

export function moveScreen({ lang, snapshot, state, notice }: HandlingView): ReaderUiScreen {
  const base = { key: 'move', title: text(lang, 'move'), back: 'action' } as const;
  if (!state.clear)
    return {
      ...base,
      body: column([...notice, line(text(lang, 'clearQuestion'))]),
      actions: [button('clear', text(lang, 'clear'), 'primary')],
    };
  const step = stepOf(state);
  const refused = refusalOf(snapshot, { type: 'move', axis: 'x', millimetres: step });
  return {
    ...base,
    body: column([
      ...notice,
      ...(refused && !notice.length ? [line(refused[lang])] : []),
      ...grid(
        MOVE_STEPS.map((value) => button('step', `${value} mm`, 'secondary', { value, selected: value === step })),
        3,
      ),
      ...AXES.map((axis) => axisRow(lang, snapshot, axis, step)),
      button('home', text(lang, 'home'), refused ? 'primary' : 'secondary', {
        disabled: !isPossible(snapshot, { type: 'home' }),
      }),
    ]),
    actions: refused ? [button('refresh', text(lang, 'refresh'))] : [],
    state: { clear: true, step },
  };
}
