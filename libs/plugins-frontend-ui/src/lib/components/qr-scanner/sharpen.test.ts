import { describe, expect, it } from 'vitest';
import { sharpen } from './sharpen';

/** A grey picture from rows of brightness values. */
function picture(rows: number[][]) {
  const data = new Uint8ClampedArray(rows.flat().flatMap((value) => [value, value, value, 255]));
  return { data, width: rows[0].length, height: rows.length } as unknown as ImageData;
}
const brightness = ({ data }: ImageData) => Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]);

describe('sharpen', () => {
  const ramp = [100, 100, 100, 100, 130, 170, 200, 200, 200, 200];

  it('turns a soft edge into a hard one, across and down', () => {
    const across = picture(Array.from({ length: 6 }, () => ramp));
    const down = picture(ramp.map((value) => Array.from({ length: 6 }, () => value)));
    sharpen(across);
    sharpen(down);
    const row = brightness(across).slice(0, ramp.length);
    expect(row[4]).toBeLessThan(110);
    expect(row[5]).toBeGreaterThan(190);
    expect(brightness(down).filter((_, i) => i % 6 === 0)).toEqual(row);
  });

  it('leaves an even picture as it is', () => {
    const even = picture(Array.from({ length: 5 }, () => [120, 120, 120, 120, 120]));
    sharpen(even);
    expect(new Set(brightness(even))).toEqual(new Set([120]));
  });
});
