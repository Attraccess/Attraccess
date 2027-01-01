// Drying the filament in a changer: how it is in there, how warm and how long.
import { DRY_CELSIUS, DRY_HOURS } from '../../../shared/filament/limits';
import { isFree, isReady } from '../../../shared/machine/canHandle';
import type { MachineView } from '../../api/views';
import type { MaterialChanger } from '../../drivers/contract';
import { failureText } from '../../control/failure';
import { duration, text } from '../texts';
import { button, label, stepper, WIDTH, type Shapes } from './draw';
import type { TileState, TileView } from './state';

export const CELSIUS_STEP = 5;
const BLOCKED = { power: 'drying_no_power', filament: 'drying_filament_out', other: 'drying_blocked' } as const;

const within = (value: number, min: number, max: number): number => Math.min(Math.max(Math.round(value), min), max);

/** What was chosen here, else what the spools in the changer ask for, else the usual. */
export function dryingOf(view: MachineView, changer: MaterialChanger, state: TileState) {
  const wanted = view.materials.find((slot) => slot.changer === changer.id && slot.drying)?.drying;
  const max = changer.drying?.maxTemperature ?? DRY_CELSIUS.max;
  return {
    celsius: within(state.celsius ?? wanted?.temperature ?? DRY_CELSIUS.default, DRY_CELSIUS.min, max),
    hours: within(state.hours ?? wanted?.hours ?? DRY_HOURS.default, DRY_HOURS.min, DRY_HOURS.max),
    max,
  };
}

export function dryPage({ lang, view, state }: TileView, changer: MaterialChanger): Shapes {
  const { drying, humidityPercent: humidity, temperature } = changer;
  const facts = [
    humidity !== null && text(lang, 'humidity', { v: Math.round(humidity) }),
    temperature !== null && `${Math.round(temperature)} °C`,
  ].filter(Boolean);
  const head: Shapes = [
    label([0, 4, WIDTH, 32], text(lang, 'dryTitle', { v: changer.name }), { style: 'title', align: 'left' }),
    label([0, 40, WIDTH, 24], facts.join(' · '), { align: 'left', color: 'muted' }),
  ];
  if (drying?.active) {
    const left = drying.minutesLeft ? text(lang, 'timeLeft', { t: duration(drying.minutesLeft * 60) }) : '';
    return [
      ...head,
      label([0, 104, WIDTH, 32], text(lang, 'drying'), { style: 'large', align: 'left' }),
      label([0, 140, WIDTH, 28], left, { align: 'left' }),
      button([0, 280, WIDTH, 60], text(lang, 'dryStop'), { id: 'dry-stop' }),
    ];
  }
  const { celsius, hours, max } = dryingOf(view, changer, state);
  const blocked = drying?.blocked ? failureText(BLOCKED[drying.blocked], {})[lang] : null;
  const reason = blocked ?? (isFree(view) ? null : text(lang, 'dryNotNow'));
  return [
    ...head,
    label([0, 84, 200, 60], text(lang, 'heat'), { align: 'left' }),
    ...stepper([212, 84, WIDTH - 212, 60], `${celsius} °C`, {
      id: 'celsius',
      step: CELSIUS_STEP,
      mayLess: celsius > DRY_CELSIUS.min,
      mayMore: celsius < max,
    }),
    label([0, 158, 200, 60], text(lang, 'hours'), { align: 'left' }),
    ...stepper([212, 158, WIDTH - 212, 60], `${hours} h`, {
      id: 'hours',
      step: 1,
      mayLess: hours > DRY_HOURS.min,
      mayMore: hours < DRY_HOURS.max,
    }),
    ...(reason ? [label([0, 226, WIDTH, 48], reason, { align: 'left', wrap: true, color: 'muted' })] : []),
    button([0, 280, WIDTH, 60], text(lang, 'dryBegin'), {
      id: 'dry',
      primary: true,
      disabled: !!reason || !isReady(view),
    }),
  ];
}
