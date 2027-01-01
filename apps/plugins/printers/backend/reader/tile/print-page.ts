// The print: what runs and what to do with it.
import type { PrinterState } from '../../drivers/contract';
import { isActive } from '../../drivers/contract';
import { isChanging } from '../../../shared/machine/canHandle';
import { duration, shortLine, stateText, text, type Lang, type TextKey } from '../texts';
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
  if (state === 'paused' && rights.control && pausable) taps.push(['resume', { id: 'resume', primary: true }]);
  if (rights.cancel && capabilities.includes('cancel')) taps.push(['cancel', { id: 'ask-cancel' }]);
  const places = columns(taps.length, [0, 232, WIDTH, BUTTON_HEIGHT]);
  return taps.map(([key, tap], at) => button(places[at], text(lang, key), tap));
}

/** Why the person can do nothing here at the moment; null when there is nothing to add. */
function why({ view }: TileView): TextKey | null {
  const { rights } = view;
  if (!view.controllable) return 'statusOnly';
  if (!rights.hasSession) return rights.mayStartSession && rights.sessionHelps ? 'needsSession' : null;
  return rights.control || rights.start ? null : 'membersMayNot';
}

function running(lang: Lang, tile: TileView): Shapes {
  const { progress, remainingSeconds, layer, totalLayers, fileName, state } = tile.view;
  const facts = [
    remainingSeconds !== null && text(lang, 'timeLeft', { t: duration(remainingSeconds) }),
    layer !== null && totalLayers && text(lang, 'layer', { n: layer, m: totalLayers }),
  ].filter(Boolean);
  const line = facts.join(', ');
  const percent = progress === null ? null : Math.round(progress);
  return [
    label([0, 28, WIDTH, 28], fileName ?? stateText(lang, state, true), { style: 'title', align: 'left' }),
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
  const busy = isChanging(view);
  const headline =
    view.starting === 'sending'
      ? 'sending'
      : busy
        ? view.filament.problem
          ? 'helpTitle'
          : 'busyTitle'
        : (HEADLINES[view.state ?? 'idle'] ?? 'ready');
  const fault = view.faults.find(({ severity }) => severity !== 'info')?.text;
  const active = view.materials.find((slot) => slot.active);
  const hint: TextKey | null = busy
    ? view.filament.problem
      ? 'helpFirst'
      : 'busyHint'
    : view.starting === 'unconfirmed'
      ? 'unconfirmed'
      : null;
  const note = hint ? text(lang, hint) : fault && shortLine(fault[lang]);
  const below: Shapes = note
    ? [label([0, 110, WIDTH, 64], note, { align: 'left', wrap: true, color: 'muted' })]
    : active
      ? [
          dot(0, 126, 24, active.color),
          label([24 + GAP, 120, WIDTH - 24 - GAP, 36], spoolName(lang, active), { align: 'left' }),
        ]
      : [];
  return [label([0, 72, WIDTH, 32], text(lang, headline), { style: 'large', align: 'left' }), ...below];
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
