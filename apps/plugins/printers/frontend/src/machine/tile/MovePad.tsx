// The round pad: an outer ring for ten millimetres, an inner one for one, and home in the middle.
import type { KeyboardEvent } from 'react';
import { usePrinterTranslations } from '../../i18n';
import type { Direction } from '../../../../shared/machine/axes';

const SIZE = 210;
const MIDDLE = SIZE / 2;
const HOME_RADIUS = 27;
const RINGS = [
  { millimetres: 10, from: 66, to: 103, fill: 'pr:fill-default' },
  { millimetres: 1, from: 29, to: 65, fill: 'pr:fill-surface-tertiary' },
];
const DIRECTIONS: { direction: Direction; angle: number; x: number; y: number }[] = [
  { direction: 'back', angle: 270, x: MIDDLE, y: 22 },
  { direction: 'right', angle: 0, x: 185, y: 109 },
  { direction: 'front', angle: 90, x: MIDDLE, y: 198 },
  { direction: 'left', angle: 180, x: 25, y: 109 },
];

/** A quarter of a ring around `angle`. */
function quarter(from: number, to: number, angle: number): string {
  const at = (radius: number, degrees: number) => {
    const turn = (degrees * Math.PI) / 180;
    return `${(MIDDLE + radius * Math.cos(turn)).toFixed(1)} ${(MIDDLE + radius * Math.sin(turn)).toFixed(1)}`;
  };
  const [start, end] = [angle - 45, angle + 45];
  return `M${at(from, start)}L${at(to, start)}A${to} ${to} 0 0 1 ${at(to, end)}L${at(from, end)}A${from} ${from} 0 0 0 ${at(from, start)}z`;
}

/** What makes a shape a button for a mouse, a keyboard and a screen reader. */
const pressable = (name: string, isEnabled: boolean, onPress: () => void) => ({
  role: 'button',
  'aria-label': name,
  'aria-disabled': !isEnabled,
  tabIndex: isEnabled ? 0 : -1,
  onClick: () => isEnabled && onPress(),
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (isEnabled && !event.repeat) onPress();
  },
});

const SHAPE =
  'pr:stroke-surface pr:stroke-3 pr:outline-none pr:focus-visible:stroke-focus pr:aria-disabled:cursor-default pr:not-aria-disabled:cursor-pointer pr:not-aria-disabled:hover:fill-accent-soft pr:not-aria-disabled:active:fill-accent-soft-hover';

export function MovePad({
  isLocked,
  mayMove,
  nameOf,
  onMove,
  onHome,
}: {
  isLocked: boolean;
  /** False as well while the printer does not know where its axes are: then only home works. */
  mayMove: boolean;
  nameOf: (direction: Direction, millimetres: number) => string;
  onMove: (direction: Direction, millimetres: number) => void;
  onHome: () => void;
}) {
  const { t } = usePrinterTranslations();
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="group"
      aria-label={t('machine.movement')}
      className="pr:size-50 pr:shrink-0 pr:touch-manipulation pr:select-none pr:@lg:size-52.5"
      data-cy="printers-move-pad"
    >
      <g className={mayMove ? undefined : 'pr:opacity-35'}>
        {RINGS.flatMap(({ millimetres, from, to, fill }) =>
          DIRECTIONS.map(({ direction, angle }) => (
            <path
              key={`${direction}-${millimetres}`}
              d={quarter(from, to, angle)}
              className={`${fill} ${SHAPE}`}
              {...pressable(nameOf(direction, millimetres), mayMove, () => onMove(direction, millimetres))}
              data-cy={`printers-move-${direction}-${millimetres}`}
            />
          )),
        )}
        <g className="pr:pointer-events-none pr:fill-foreground pr:text-xs" textAnchor="middle" aria-hidden>
          {DIRECTIONS.map(({ direction, x, y }) => (
            <text key={direction} x={x} y={y}>
              {t(`machine.short.${direction}`)}
            </text>
          ))}
          <g className="pr:fill-muted pr:text-[11px]">
            <text x="147" y="37">
              10
            </text>
            <text x="131" y="63">
              1
            </text>
          </g>
        </g>
      </g>
      <g className={isLocked ? 'pr:opacity-35' : undefined}>
        <circle
          cx={MIDDLE}
          cy={MIDDLE}
          r={HOME_RADIUS}
          className={`pr:fill-default ${SHAPE}`}
          {...pressable(t('machine.home'), !isLocked, onHome)}
          data-cy="printers-operate-home"
        />
        <path
          d="M95 105l10-9 10 9v9h-20z"
          className="pr:pointer-events-none pr:fill-none pr:stroke-foreground pr:stroke-2"
        />
      </g>
    </svg>
  );
}
