import { lineOffset } from '../../../../shared/filament/layout';
import type { MaterialSlot } from '../../api';
import { OUTLINE, UNKNOWN } from './drawing';

const WIDTH = 1000;
/** Where the nozzle sits in the bar below. */
const NOZZLE_X = 50;

export interface SpoolLine {
  slot: MaterialSlot | null;
  isFilled: boolean;
}

/** The way of the filament from every filled slot down to the nozzle, in colour from the one that is loaded. */
export function SpoolLines({
  unit,
  external,
  isMoving,
  movingSlot,
}: {
  unit: SpoolLine[];
  external: SpoolLine | null;
  isMoving: boolean;
  /** While filament moves, the way it takes. */
  movingSlot: number | null;
}) {
  const hasExternal = external !== null;
  const lines = [
    ...unit.map((line, at) => ({ ...line, x: lineOffset(at, unit.length, hasExternal) * WIDTH })),
    // Alone, the holder stands in the middle.
    ...(external ? [{ ...external, x: unit.length ? WIDTH * 0.9 : WIDTH / 2 }] : []),
  ];
  const path = (x: number) => `M${x} 0V16H${NOZZLE_X}V34`;
  const isLit = ({ slot }: SpoolLine) =>
    !!slot && (isMoving && movingSlot !== null ? slot.slot === movingSlot : !!slot.active);
  return (
    <svg
      viewBox={`0 0 ${WIDTH} 34`}
      preserveAspectRatio="none"
      className="pr:block pr:h-8.5 pr:w-full"
      fill="none"
      aria-hidden
      data-cy="printers-spool-lines"
    >
      {lines
        .filter((line) => line.isFilled)
        .map((line) => (
          <path
            key={line.x}
            d={path(line.x)}
            vectorEffect="non-scaling-stroke"
            stroke="var(--border)"
            strokeWidth="2"
          />
        ))}
      {lines.filter(isLit).map((line) => (
        <g key={line.x} data-cy={`printers-line-${line.slot?.slot}`}>
          <path d={path(line.x)} vectorEffect="non-scaling-stroke" stroke={OUTLINE} strokeWidth="7" />
          <path
            d={path(line.x)}
            vectorEffect="non-scaling-stroke"
            stroke={line.slot?.color ?? UNKNOWN}
            strokeWidth="5"
            strokeDasharray={isMoving ? '8 6' : undefined}
          />
        </g>
      ))}
    </svg>
  );
}
