// The print: what runs and what to do with it.
import type { MachineView } from '../../api/views';
import type { PrinterState } from '../../drivers/contract';
import { isActive } from '../../drivers/contract';
import { isChanging, isMoving, workOf } from '../../../shared/machine/canHandle';
import { duration, problemText, shortLine, stateText, text, workText, type Lang, type TextKey } from '../texts';
import { area, button, columns, dot, GAP, label, WIDTH, type Shapes, type Tap } from './draw';
import type { TileView } from './state';
import { spoolName } from './words';

const BUTTON_HEIGHT = 72;

function startButtons(lang: Lang, { view }: TileView): Shapes {
  if (!view.rights.start || !view.controllable || !view.capabilities.includes('start')) return [];
  const disabled = view.starting !== null || view.state === 'error' || isChanging(view);
  return [button([0, 182, WIDTH, BUTTON_HEIGHT], text(lang, 'chooseFile'), { id: 'files', primary: true, disabled })];
}

function runningButtons(lang: Lang, { view }: TileView): Shapes {
  const { rights, state, capabilities, controllable } = view;
  if (!controllable) return [];
  const pausable = capabilities.includes('pause');
  const taps: [TextKey, Tap][] = [];
  if (state === 'printing' && rights.cancel && pausable) taps.push(['pause', { id: 'pause' }]);
  // The printer would go on without its filament.
  const disabled = view.filament.operation !== null;
  if (state === 'paused' && rights.control && pausable)
    taps.push(['resume', { id: 'resume', primary: true, disabled }]);
  if (rights.cancel && capabilities.includes('cancel')) taps.push(['cancel', { id: 'ask-cancel' }]);
  const places = columns(taps.length, [0, 232, WIDTH, BUTTON_HEIGHT]);
  return taps.map(([key, tap], at) => button(places[at], text(lang, key), tap));
}

/** Why the person can do nothing here at the moment; null when there is nothing to add. */
function why({ view }: TileView): TextKey | null {
  const { rights } = view;
  if (!view.controllable) return 'statusOnly';
  if (!rights.hasSession) return rights.mayStartSession && rights.sessionHelps ? 'needsSession' : null;
  if (rights.control) return null;
  // Also true for somebody who may control the printer, but not the print of another person.
  if (isActive(view.state ?? 'idle')) return 'notYourPrint';
  return rights.start ? null : 'membersMayNot';
}

const seriousFault = ({ faults }: MachineView) => faults.find(({ severity }) => severity === 'serious');

/** What somebody should know about the printer now; null when it is as usual. */
function hint(lang: Lang, view: MachineView): string | null {
  const { operation, problem } = view.filament;
  if (problem) return problem.answers.length ? text(lang, 'helpFirst') : problemText(lang, problem);
  const isPaused = view.state === 'paused';
  if (operation && (isPaused || !isActive(view.state ?? 'idle')))
    return text(lang, !isMoving(view) ? 'busyNow' : isPaused ? 'resumeLater' : 'busyHint');
  if (view.starting === 'unconfirmed') return text(lang, 'unconfirmed');
  const fault = seriousFault(view) ?? view.faults.find(({ severity }) => severity !== 'info');
  return fault ? shortLine(fault.text[lang]) : null;
}

function running(lang: Lang, tile: TileView): Shapes {
  const { progress, remainingSeconds, layer, totalLayers, fileName, state } = tile.view;
  const facts = [
    remainingSeconds !== null && text(lang, 'timeLeft', { t: duration(remainingSeconds) }),
    layer !== null && totalLayers && text(lang, 'layer', { n: layer, m: totalLayers }),
  ].filter(Boolean);
  const line = facts.join(', ');
  const percent = progress === null ? null : Math.round(progress);
  const note = hint(lang, tile.view);
  return [
    label([0, 28, WIDTH, 28], fileName ? shortLine(fileName) : stateText(lang, state, true), {
      style: 'title',
      align: 'left',
    }),
    ...(percent === null
      ? []
      : [
          label([0, 68, 140, 48], `${percent} %`, { style: 'display', align: 'left' }),
          area([0, 130, WIDTH, 14], { fill: 'surface-secondary', radius: 7 }),
          ...(percent > 0
            ? [area([0, 130, Math.max(14, Math.round((WIDTH * percent) / 100)), 14], { fill: 'primary', radius: 7 })]
            : []),
        ]),
    label([148, 78, WIDTH - 148, 36], line.charAt(0).toUpperCase() + line.slice(1), { color: 'muted', align: 'right' }),
    ...(note ? [label([0, 152, WIDTH, 72], note, { align: 'left', wrap: true, color: 'muted' })] : []),
  ];
}

const HEADLINES: Partial<Record<PrinterState, TextKey>> = {
  idle: 'ready',
  finished: 'finished',
  cancelled: 'cancelled',
  failed: 'failed',
  error: 'error',
};

/** Nothing prints: whether it can, and with which filament. */
function free(lang: Lang, tile: TileView): Shapes {
  const { view } = tile;
  const work = workOf(view);
  const isSerious = !!seriousFault(view);
  const headline =
    view.starting === 'sending'
      ? text(lang, 'sending')
      : !isChanging(view)
        ? text(lang, (isSerious ? 'error' : HEADLINES[view.state ?? 'idle']) ?? 'ready')
        : view.filament.problem
          ? text(lang, 'helpTitle')
          : isMoving(view) || !work
            ? text(lang, 'busyTitle')
            : workText(lang, work);
  const active = view.materials.find((slot) => slot.active);
  const note = hint(lang, view);
  const below: Shapes = note
    ? [label([0, 110, WIDTH, 64], note, { align: 'left', wrap: true, color: 'muted' })]
    : active
      ? [
          dot(0, 126, 24, active.color),
          label([24 + GAP, 120, WIDTH - 24 - GAP, 36], spoolName(lang, active), { align: 'left' }),
        ]
      : [];
  const color = isSerious ? ({ color: 'danger' } as const) : {};
  return [label([0, 72, WIDTH, 32], headline, { style: 'large', align: 'left', ...color }), ...below];
}

export function printPage(tile: TileView): Shapes {
  const { lang, view } = tile;
  if (!view.online)
    return [
      label([0, 96, WIDTH, 32], text(lang, 'offline'), { style: 'large', align: 'left' }),
      label([0, 136, WIDTH, 72], text(lang, 'offlineHint'), { align: 'left', wrap: true, color: 'muted' }),
    ];
  const isRunning = view.state !== null && isActive(view.state);
  const buttons = isRunning ? runningButtons(lang, tile) : startButtons(lang, tile);
  // The reason stands where the buttons would be. Somebody else's print can be cancelled without a session.
  const reason = buttons.length ? null : why(tile);
  return [
    ...(isRunning ? running(lang, tile) : free(lang, tile)),
    ...buttons,
    ...(reason
      ? [
          label([0, isRunning ? 232 : 182, WIDTH, 72], text(lang, reason), {
            align: 'left',
            wrap: true,
            color: 'muted',
          }),
        ]
      : []),
  ];
}
