import { COMMON_COLORS, nearestColor } from '../../shared/filament/filaments';

describe('colours in words', () => {
  it.each([
    ['#A3D8E1', 'lightblue'],
    ['#161616', 'black'],
    ['#c1c1c1', 'silver'],
    ['#fafafa', 'white'],
    ['#00FF00', 'green'],
    ['#c12e1f', 'red'],
    ['#ff0000', 'red'],
    ['#2850E0', 'blue'],
    ['#0000ff', 'blue'],
    ['#1f79c1', 'blue'],
    ['#87ceeb', 'lightblue'],
    ['#8000ff', 'purple'],
    ['#ffa500', 'orange'],
    ['#0b5d2e', 'green'],
    ['#8b4513', 'brown'],
  ])('calls %s %s', (color, name) => expect(nearestColor(color)).toBe(name));

  it('names every common colour itself, and nothing that is no colour', () => {
    for (const { key, color } of COMMON_COLORS) expect(nearestColor(color)).toBe(key);
    expect([nearestColor(null), nearestColor('red')]).toEqual([null, null]);
  });
});
