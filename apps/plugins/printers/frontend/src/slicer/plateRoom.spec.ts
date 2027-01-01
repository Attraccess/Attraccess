import { expect, it } from 'vitest';
import type { Room } from './EditorLayout';
import { plateRoom } from './plateRoom';

const room: Room = {
  isSheet: false,
  toolColumns: 1,
  insets: { left: 0, right: 372, top: 0, bottom: 0 },
  corner: 0,
  cornerWidth: 0,
};
const none = { width: 0, height: 0 };
const numbers = { width: 272, height: 300 };

it('puts the numbers at the side of the plate where that leaves enough of the width', () => {
  expect(plateRoom(room, 1440, 48, numbers)).toEqual({
    isBeside: true,
    hasListRoom: true,
    insets: { left: 48 + 12 + 272 + 12, right: 372, top: 0, bottom: 0 },
  });
});

it('puts them above the plate in a narrow or low window', () => {
  const above = { isBeside: false, hasListRoom: false, insets: { left: 60, right: 372, top: 312, bottom: 0 } };
  expect(plateRoom(room, 800, 48, numbers)).toEqual(above);
  // Wide enough for the list of objects to stay beside the plate.
  expect(plateRoom(room, 1040, 48, numbers)).toEqual({ ...above, hasListRoom: true });
  expect(plateRoom({ ...room, toolColumns: 2 }, 1440, 48, numbers)).toEqual(above);
});

it('puts them below the plate on a phone, over the closed sheet', () => {
  const phone = { ...room, isSheet: true, insets: { left: 0, right: 0, top: 48, bottom: 120 } };
  expect(plateRoom(phone, 390, 48, numbers)).toEqual({
    isBeside: false,
    hasListRoom: false,
    insets: { left: 60, right: 0, top: 48, bottom: 432 },
  });
});

it('takes no room for numbers that are not shown', () => {
  expect(plateRoom({ ...room, cornerWidth: 100 }, 1440, 48, none).insets).toEqual({
    left: 60,
    right: 472,
    top: 0,
    bottom: 0,
  });
});
