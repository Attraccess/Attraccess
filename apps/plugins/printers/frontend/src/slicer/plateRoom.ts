// Where the numbers of a tool stand on the canvas, and what that leaves of it for the plate.
import type { Room } from './EditorLayout';
import type { Insets } from './scene/stage';

/** The distance of what floats over the plate to the edge and to each other. */
const GAP = 12;
/** So much of the width is kept for the plate before it moves aside for the numbers of a tool. */
const LEAST_WIDTH = 420;
/** The list of objects at the bottom left. */
const LIST_WIDTH = 240;

/** All sizes are 0 while they are not measured or, for the numbers, while no tool shows any. */
export function plateRoom(
  room: Room,
  width: number,
  toolsWidth: number,
  numbers: { width: number; height: number },
): {
  isBeside: boolean;
  /** The list of objects stays while a tool shows its numbers; elsewhere they would cover the plate together. */
  hasListRoom: boolean;
  insets: Insets;
} {
  const { insets, isSheet } = room;
  const left = toolsWidth + GAP;
  // On a phone they lie below the plate, elsewhere at its side, or above it in a window too low or too narrow for that.
  const isRoomy = !isSheet && room.toolColumns === 1;
  const free = width ? width - insets.right : Infinity;
  const isBeside = isRoomy && free - left - numbers.width >= LEAST_WIDTH;
  const aside = numbers.width ? numbers.width + GAP : 0;
  const covered = numbers.height ? numbers.height + GAP : 0;
  return {
    isBeside,
    hasListRoom: isRoomy && free >= LEAST_WIDTH + LIST_WIDTH,
    insets: {
      right: insets.right + room.cornerWidth,
      left: left + (isBeside ? aside : 0),
      top: insets.top + (isBeside || isSheet ? 0 : covered),
      bottom: insets.bottom + (isSheet ? covered : 0),
    },
  };
}
