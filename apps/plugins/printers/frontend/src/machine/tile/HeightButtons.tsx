import { Button } from '@attraccess/plugins-frontend-ui';
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import type { Direction } from '../../../../shared/machine/axes';

const MOVES: [Direction, number][] = [
  ['up', 10],
  ['up', 1],
  ['down', 1],
  ['down', 10],
];

/** The distance between nozzle and bed, one button for each way. */
export function HeightButtons({
  mayMove,
  busy,
  nameOf,
  onMove,
}: {
  mayMove: boolean;
  /** What is being sent. The buttons stay on meanwhile, or the keyboard would lose its place. */
  busy: string | null;
  nameOf: (direction: Direction, millimetres: number) => string;
  onMove: (direction: Direction, millimetres: number) => void;
}) {
  return (
    <div className="pr:grid pr:w-full pr:gap-1">
      {MOVES.map(([direction, millimetres]) => (
        <Button
          key={`${direction}-${millimetres}`}
          variant="secondary"
          fullWidth
          className="pr:h-11 pr:rounded-2xl pr:px-3 pr:*:w-full pr:*:justify-between"
          isDisabled={!mayMove}
          isPending={busy === `move-${direction}-${millimetres}`}
          aria-label={nameOf(direction, millimetres)}
          onPress={() => onMove(direction, millimetres)}
          data-cy={`printers-move-${direction}-${millimetres}`}
        >
          {direction === 'up' ? <ArrowUpIcon className="pr:size-4" /> : <ArrowDownIcon className="pr:size-4" />}
          <span className="pr:tabular-nums">{millimetres} mm</span>
        </Button>
      ))}
    </div>
  );
}
