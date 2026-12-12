import { focusBoxFromMap, modelInput } from './focus-box';

const SIDE = 8;
const map = (cells: [number, number, number][], background = 0.1) => {
  const values = new Float32Array(SIDE * SIDE).fill(background);
  for (const [x, y, v] of cells) values[y * SIDE + x] = v;
  return values;
};

describe('focusBoxFromMap', () => {
  it('is the bounding box of the pixels above half the strongest response, in fractions', () => {
    const box = focusBoxFromMap(
      map([
        [2, 1, 0.9],
        [4, 3, 1],
        [3, 2, 0.4], // below the threshold of the scaled map
      ]),
      SIDE,
    );
    expect(box).toEqual({ x0: 2 / SIDE, y0: 1 / SIDE, x1: 5 / SIDE, y1: 4 / SIDE });
  });

  it('scales the map first, so a weak response still counts', () => {
    expect(focusBoxFromMap(map([[6, 6, 0.3]], 0.01), SIDE)).toEqual({
      x0: 6 / SIDE,
      y0: 6 / SIDE,
      x1: 7 / SIDE,
      y1: 7 / SIDE,
    });
  });

  it('is null for a flat map: nothing stands out', () => {
    expect(focusBoxFromMap(new Float32Array(SIDE * SIDE).fill(0.4), SIDE)).toBeNull();
  });
});

describe('modelInput', () => {
  it('is planar and ImageNet normalised', () => {
    const rgb = new Uint8Array([255, 0, 0, 0, 255, 0]);
    const input = modelInput(rgb, 1 as number); // side 1 reads one pixel only
    expect(input).toHaveLength(3);
    expect(input[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(input[1]).toBeCloseTo((0 - 0.456) / 0.224, 4);
    expect(input[2]).toBeCloseTo((0 - 0.406) / 0.225, 4);
  });
});
