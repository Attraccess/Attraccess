import { moveTo, type Direction } from '../../../shared/machine/axes';

describe('what moves where, seen from the front of the printer', () => {
  const moves = (bedAxis: 'y' | 'z' | null) =>
    (['left', 'right', 'back', 'front', 'up', 'down'] as Direction[]).map((direction) => {
      const { axis, sign, label } = moveTo(direction, bedAxis);
      return `${label} ${axis}${sign > 0 ? '+' : '-'}`;
    });

  it.each([
    ['y' as const, ['headLeft x-', 'headRight x+', 'bedBack y-', 'bedFront y+', 'headUp z+', 'headDown z-']],
    ['z' as const, ['headLeft x-', 'headRight x+', 'headBack y+', 'headFront y-', 'bedUp z-', 'bedDown z+']],
    [null, ['headLeft x-', 'headRight x+', 'headBack y+', 'headFront y-', 'apart z+', 'closer z-']],
  ])('with a bed that moves along %s', (bedAxis, expected) => {
    expect(moves(bedAxis)).toEqual(expected);
  });
});
