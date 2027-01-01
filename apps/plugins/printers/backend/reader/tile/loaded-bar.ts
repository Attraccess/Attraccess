// The bar under the spools. Always about the filament in the print head and nothing else: what it is, a change of it,
// or what is wrong with it.
import { changeOf, moveOf } from '../../../shared/filament/change';
import { slotLabel } from '../../../shared/filament/layout';
import { canHandle, isReady } from '../../../shared/machine/canHandle';
import type { MachineView } from '../../api/views';
import type { FilamentAnswer } from '../../drivers/contract';
import { problemText, text, type Lang, type TextKey } from '../texts';
import { area, button, columns, dot, HEIGHT, icon, label, WIDTH, type Shapes } from './draw';
import type { TileView } from './state';
import { spoolName } from './words';

const NORMAL_HEIGHT = 72;
/** Somebody has to read what to do and answer. The buttons under the spools, which do nothing then, make room. */
const PROBLEM_HEIGHT = 166;
/** Only what went wrong: whatever is tried next ends it, so the buttons under the spools stay. */
const NOTE_HEIGHT = 112;
/** Right of the nozzle. */
const LEFT = 52;
/** Where the lines from the spools end. */
export const NOZZLE_X = 26;

/** A problem that takes the place of the buttons under the spools. */
export const isInTheWay = (view: MachineView): boolean =>
  !!view.filament.problem && (view.filament.problem.answers.length > 0 || !isReady(view));

export const barTop = (view: MachineView): number =>
  HEIGHT - (isInTheWay(view) ? PROBLEM_HEIGHT : view.filament.problem ? NOTE_HEIGHT : NORMAL_HEIGHT);

const ANSWERS: Record<FilamentAnswer, TextKey> = { retry: 'answerRetry', done: 'answerDone', abort: 'problemAbort' };

function problemShapes(lang: Lang, view: MachineView, top: number): Shapes {
  const { problem } = view.filament;
  if (!problem) return [];
  // Some printers take the answer only on their own screen.
  const takesAnswers = view.capabilities.includes('filament-retry');
  const answers = view.rights.control && view.controllable && takesAnswers ? problem.answers : [];
  const isElsewhere = problem.answers.length > 0 && !takesAnswers;
  const places = columns(Math.max(answers.length, 2), [LEFT, top + PROBLEM_HEIGHT - 60, WIDTH - LEFT - 8, 52]);
  return [
    label([LEFT, top + 6, WIDTH - LEFT - 8, problem.answers.length ? 96 : 150], problemText(lang, problem), {
      align: 'left',
      wrap: true,
    }),
    ...(isElsewhere
      ? [label([LEFT, top + PROBLEM_HEIGHT - 46, WIDTH - LEFT - 8, 38], text(lang, 'answerThere'), { align: 'left' })]
      : []),
    // The answer that goes on stands last, where the hand expects it.
    ...[...answers].reverse().map((id, at) =>
      button(places[at + places.length - answers.length], text(lang, ANSWERS[id]), {
        id,
        primary: id === answers[0],
        onBar: true,
      }),
    ),
  ];
}

function changeShapes(lang: Lang, view: MachineView, top: number): Shapes {
  const { materials, filament } = view;
  const { operation } = filament;
  if (!operation) return [];
  const change = changeOf(operation, materials);
  const slot =
    materials.find((item) => item.slot === operation.slot) ??
    (change.kind === 'unload' ? materials.find((item) => item.active) : undefined);
  const title =
    change.kind !== 'other' && slot
      ? text(lang, change.kind === 'load' ? 'loadingSlot' : 'unloadingSlot', { v: spoolName(lang, slot, ', ') })
      : [text(lang, operation.step), slot && slotLabel(slot)].filter(Boolean).join(' · ');
  const width = WIDTH - LEFT - 10;
  if (!change.steps.length) return [label([LEFT, top, width, NORMAL_HEIGHT], title, { align: 'left' })];
  const places = columns(change.steps.length, [LEFT, top + 38, width, 4], 6);
  return [
    label([LEFT, top + 6, width, 28], title, { align: 'left' }),
    ...change.steps.flatMap((step, at): Shapes => {
      const [x, y, w, h] = places[at];
      const isNow = at === change.current;
      return [
        { box: [x, y, w, h], radius: 0, fill: isNow ? 'warning' : at < change.current ? 'primary' : 'border' },
        label([x, y + 6, w, 22], text(lang, `short-${step}` as TextKey), {
          style: 'small',
          align: 'left',
          color: isNow ? 'text' : 'muted',
        }),
      ];
    }),
  ];
}

/** What is loaded, or that nothing is, and why that cannot be changed right now. */
function loadedKey(view: MachineView, isLoaded: boolean, takesLoad: boolean): TextKey {
  const inCharge = view.rights.control && view.controllable;
  if (!takesLoad && !inCharge) return isLoaded ? 'loadedNow' : 'nothingLoaded';
  if (!takesLoad) return isLoaded ? 'atThePrinter' : 'loadAtThePrinter';
  if (isReady(view)) return isLoaded ? 'loadedNow' : 'nothingLoadedChoose';
  // With nothing else in the way, it is the drying.
  if (canHandle(view)) return isLoaded ? 'changeAfterDrying' : 'loadAfterDrying';
  return isLoaded ? 'changeWhenReady' : 'loadWhenReady';
}

function loadedShapes({ lang, view, state }: TileView, top: number): Shapes {
  const active = view.materials.filter((slot) => slot.active);
  const inCharge = view.rights.control && view.controllable;
  const takesLoad = inCharge && view.capabilities.includes('load');
  const mayUnload = takesLoad && !state.sentAt && (active.length > 0 || !view.materials.length);
  const { problem } = view.filament;
  const width = WIDTH - LEFT - (mayUnload ? 124 : 10);
  const two = (upper: string, lower: string): Shapes => [
    label([LEFT, top + 10, width, 20], upper, { style: 'small', align: 'left', color: 'muted' }),
    label([LEFT, top + 32, width, 28], lower, { align: 'left' }),
  ];
  const one = (value: string): Shapes => [
    label([LEFT, top + 4, width, NORMAL_HEIGHT - 8], value, { align: 'left', wrap: true }),
  ];
  const what = state.sentAt
    ? one(text(lang, 'commandSent'))
    : problem
      ? [label([LEFT, top + 4, width, NOTE_HEIGHT - 8], problemText(lang, problem), { align: 'left', wrap: true })]
      : !view.materials.length
        ? one(text(lang, 'notReported'))
        : active.length
          ? two(text(lang, loadedKey(view, true, takesLoad)), active.map((slot) => spoolName(lang, slot)).join(' · '))
          : one(text(lang, loadedKey(view, false, takesLoad)));
  return [
    ...what,
    ...(mayUnload
      ? [
          button([WIDTH - 118, top + 10, 108, 52], text(lang, 'unload'), {
            id: 'unload',
            onBar: true,
            disabled: !isReady(view),
          }),
        ]
      : []),
  ];
}

/** The filament the nozzle has, or is getting. */
function nozzleColor({ materials, filament: { operation } }: MachineView): string | null | undefined {
  const moving = operation && materials.find((slot) => moveOf(slot, operation, materials) === 'load');
  const shown = moving ?? materials.find((slot) => slot.active);
  return shown ? shown.color : undefined;
}

export function loadedBar(tile: TileView): Shapes {
  const { lang, view } = tile;
  const top = barTop(view);
  const color = nozzleColor(view);
  const { problem, operation } = view.filament;
  return [
    { box: [0, top, WIDTH, HEIGHT - top], fill: 'surface-secondary' },
    ...(problem ? [area([0, top, 5, HEIGHT - top], { fill: 'warning', radius: 0 })] : []),
    icon(NOZZLE_X - 19, top + 17, 38, 'nozzle'),
    ...(color === undefined ? [] : [dot(NOZZLE_X - 7, top + 24, 14, color)]),
    ...(isInTheWay(view)
      ? problemShapes(lang, view, top)
      : operation
        ? changeShapes(lang, view, top)
        : loadedShapes(tile, top)),
  ];
}
