// Home and move the axes, after somebody said that the build space is clear.
import { heightTitle, moveTo, padTitle, type Direction } from '../../../shared/machine/axes';
import { canHandle, isFree, isWorking } from '../../../shared/machine/canHandle';
import type { MachineView } from '../../api/views';
import { text, type TextKey } from '../texts';
import { button, label, WIDTH, type Shapes } from './draw';
import type { TileState, TileView } from './state';

const CENTER = { x: 126, y: 148 };
const OUTER: [number, number] = [76, 122];
const INNER: [number, number] = [34, 74];
const HOME = 31;
/** Where each direction lies on the pad, in degrees clockwise from the right, and its name. */
const PAD: { direction: Direction; at: number; name: TextKey; x: number; y: number }[] = [
  { direction: 'right', at: 0, name: 'right', x: 99, y: 0 },
  { direction: 'front', at: 90, name: 'front', x: 0, y: 99 },
  { direction: 'left', at: 180, name: 'left', x: -99, y: 0 },
  { direction: 'back', at: 270, name: 'back', x: 0, y: -99 },
];
/** Half of the gap between two parts of a ring, in degrees. */
const SEAM = { outer: 1, inner: 2 };
const LOCK_TOP = 280;

/** What a title of the pad or the buttons is called here. */
const PARTS = { head: 'headOnly', bed: 'bedName', headAndBed: 'headAndBed', distance: 'distance' } as const;

const isPossible = (view: MachineView): boolean => canHandle(view) && isFree(view) && !isWorking(view);

/** Whatever begins in the printer meanwhile ends the promise that nothing is in the way. Homing is a move itself. */
export const isUnlocked = (view: MachineView, state: TileState): boolean =>
  !!state.clear && canHandle(view) && isFree(view) && (isPossible(view) || view.filament.operation?.step === 'homing');

/** The command of a tap on the pad or the buttons beside it. */
export function moveOperation(view: MachineView, direction: string, millimetres: number) {
  const known = (['back', 'right', 'front', 'left', 'up', 'down'] as const).find((item) => item === direction);
  if (!known) return null;
  const { axis, sign } = moveTo(known, view.bedAxis);
  return { type: 'move', axis, millimetres: sign * millimetres } as const;
}

function pad({ lang }: TileView, mayMove: boolean, mayHome: boolean): Shapes {
  const part = (direction: Direction, at: number, [inner, outer]: [number, number], seam: number, value: number) =>
    ({
      sector: [CENTER.x, CENTER.y, inner, outer, (at + 315 + seam) % 360, (at + 45 - seam) % 360],
      fill: inner === INNER[0] ? 'border' : 'surface-secondary',
      id: `mv-${direction}`,
      value,
      disabled: !mayMove,
    }) satisfies Shapes[number];
  return [
    ...PAD.flatMap(({ direction, at }) => [
      part(direction, at, OUTER, SEAM.outer, 10),
      part(direction, at, INNER, SEAM.inner, 1),
    ]),
    ...PAD.map(({ name, x, y }) =>
      label([CENTER.x + x - 27, CENTER.y + y - 11, 54, 22], text(lang, name), { style: 'small', disabled: !mayMove }),
    ),
    label([CENTER.x + 58, CENTER.y - 88, 24, 18], '10', { style: 'small', disabled: !mayMove }),
    label([CENTER.x + 28, CENTER.y - 52, 18, 18], '1', { style: 'small', disabled: !mayMove }),
    {
      box: [CENTER.x - HOME, CENTER.y - HOME, 2 * HOME, 2 * HOME],
      radius: HOME,
      fill: 'primary-soft',
      color: 'on-primary-soft',
      symbol: 'home',
      id: 'home',
      disabled: !mayHome,
    },
  ];
}

const HEIGHTS = [
  { direction: 'up', value: 10 },
  { direction: 'up', value: 1 },
  { direction: 'down', value: 1 },
  { direction: 'down', value: 10 },
] as const;

export function movePage(tile: TileView): Shapes {
  const { lang, view, state } = tile;
  const possible = isPossible(view);
  const unlocked = isUnlocked(view, state);
  const mayHome = unlocked && possible;
  const mayMove = mayHome && view.homed !== false;
  const words: TextKey = unlocked
    ? view.homed === false
      ? 'notHomed'
      : 'unlocked'
    : possible
      ? 'isClear'
      : view.state === 'paused'
        ? 'notPaused'
        : 'moveNotNow';
  const hasButton = unlocked || possible;
  return [
    label([0, 0, 2 * CENTER.x, 22], text(lang, PARTS[padTitle(view.bedAxis)]), { style: 'small', color: 'muted' }),
    label([288, 0, WIDTH - 288, 22], text(lang, PARTS[heightTitle(view.bedAxis)]), { style: 'small', color: 'muted' }),
    ...pad(tile, mayMove, mayHome),
    ...HEIGHTS.map(({ direction, value }, at) =>
      button([288, 26 + at * 62, WIDTH - 288, 56], `${value} mm`, {
        id: `mv-${direction}`,
        value,
        symbol: direction,
        disabled: !mayMove,
      }),
    ),
    { box: [0, LOCK_TOP, WIDTH, 66], fill: 'surface-secondary' },
    label([12, LOCK_TOP + 4, WIDTH - (hasButton ? 184 : 24), 58], text(lang, words), { align: 'left', wrap: true }),
    ...(hasButton
      ? [
          button([WIDTH - 164, LOCK_TOP + 7, 156, 52], text(lang, unlocked ? 'lock' : 'unlock'), {
            id: unlocked ? 'lock' : 'unlock',
            primary: !unlocked,
            onBar: true,
          }),
        ]
      : []),
  ];
}
