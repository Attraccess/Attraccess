import { readToolpath, reduced, serializeToolpath, type Toolpath } from './toolpath';

const read = (lines: string[], maxSegments?: number) => readToolpath(Buffer.from(lines.join('\n')), maxSegments);
const segments = ({ lines, feature }: Toolpath) =>
  Array.from({ length: feature.length }, (_, index) => [0, 1, 2, 3].map((at) => lines.at(index * 4 + at)));

const START = ['M83', ';LAYER_CHANGE', ';Z:0.2', ';TYPE:Outer wall', 'G1 X0 Y0'];

describe('the layers of a sliced file', () => {
  it('reads Bambu and Orca comments, tools and heights', () => {
    const { toolpath } = read([
      'M83',
      '; CHANGE_LAYER',
      '; Z_HEIGHT: 0.28',
      '; FEATURE: Outer wall',
      'G1 X10 E1',
      'T2',
      'T255',
      '; FEATURE: Sparse infill',
      'G1 X10 Y10 E1 ; X99',
      ';LAYER_CHANGE',
      'G1 X20 F600',
      'G1 X30 E1',
    ]);
    expect(toolpath.layers).toEqual([
      { z: 0.28, start: 0, count: 2 },
      { z: 0.28, start: 2, count: 1 },
    ]);
    expect(toolpath.features).toEqual(['Outer wall', 'Sparse infill']);
    expect(segments(toolpath)).toEqual([
      [0, 0, 10, 0],
      [10, 0, 10, 10],
      [20, 10, 30, 10],
    ]);
    expect([0, 1, 2].map((index) => toolpath.tool.at(index))).toEqual([0, 2, 2]);
  });

  it('counts absolute extrusion, resets and retracts right', () => {
    const { toolpath, wasteShare } = read([
      'M82',
      ';LAYER_CHANGE',
      ';TYPE:Outer wall',
      'G92 E0',
      'G1 X10 E3',
      'G1 X12 E2',
      'G1 X20 E3',
      'G92 E0',
      'FLUSH_START',
      '; FLUSH_START',
      'G1 E4',
      '; FLUSH_END',
      'G1 X30 E4',
    ]);
    // 3 + 1 printed, 4 flushed; the retract and the last travel extrude nothing.
    expect(segments(toolpath)).toHaveLength(2);
    expect(wasteShare).toBe(0.5);
  });

  it('follows arcs in both directions and whole circles', () => {
    const quarter = read([...START, 'G1 X10 Y0', 'G3 X0 Y10 I-10 J0 E1']).toolpath;
    const ends = segments(quarter);
    expect(ends).toHaveLength(6);
    expect(ends.at(-1)?.slice(2)).toEqual([0, 10]);
    for (const [, , x, y] of ends) expect(Math.hypot(x, y)).toBeCloseTo(10, 4);
    expect(segments(read([...START, 'G1 X10 Y0', 'G2 X0 Y10 I-10 J0 E1']).toolpath)).toHaveLength(18);
    expect(segments(read([...START, 'G1 X10 Y0', 'G2 X10 Y0 I-10 J0 E1']).toolpath)).toHaveLength(24);
  });

  it('finds the prime tower also behind the part of the picture that is kept', () => {
    const lines = [...START, ...Array.from({ length: 20 }, (_, index) => `G1 X${index + 1} E1`)];
    const { toolpath, tower, wasteShare } = read(
      [...lines, ';TYPE:Prime tower', 'G1 X100 Y100', 'G1 X120 Y130 E20'],
      10,
    );
    expect(toolpath).toMatchObject({ truncated: true });
    expect(toolpath.feature.length).toBe(10);
    expect(tower).toEqual({ minX: 100, minY: 100, maxX: 120, maxY: 130 });
    expect(wasteShare).toBe(0.5);
  });

  it('joins short lines first and then keeps the walls before the infill, always within the limit', () => {
    const zigzag = (feature: string, from: number, count: number) => [
      `;TYPE:${feature}`,
      `G1 X0 Y${from}`,
      ...Array.from({ length: count }, (_, index) => `G1 X${index % 2 ? 0 : 50} Y${from + index / 10} E1`),
    ];
    const fine = read([...START, ...Array.from({ length: 100 }, (_, index) => `G1 X${(index + 1) / 10} E1`)]).toolpath;
    const joined = reduced(fine, 30);
    expect(joined.feature.length).toBeLessThanOrEqual(30);
    expect(segments(joined).at(-1)?.[2]).toBe(10);
    expect(reduced(fine, 100)).toBe(fine);

    const layer = [...zigzag('Outer wall', 0, 40), ...zigzag('Sparse infill', 50, 400)];
    const path = read([...START, ...layer, ';LAYER_CHANGE', ';Z:0.4', ...layer]).toolpath;
    for (const limit of [200, 80, 30, 1]) {
      const { feature, layers } = reduced(path, limit);
      expect(feature.length).toBeLessThanOrEqual(limit);
      expect(layers.map(({ z }) => z)).toEqual([0.2, 0.4]);
      expect(layers.reduce((sum, { count }) => sum + count, 0)).toBe(feature.length);
    }
    const walls = (limit: number) => {
      const { feature } = reduced(path, limit);
      return Array.from({ length: feature.length }, (_, index) => feature.at(index)).filter((item) => item === 0)
        .length;
    };
    expect(walls(200)).toBe(80);
    expect(walls(80)).toBe(80);
  });

  it('writes numbers a page can read without copying them', () => {
    const data = serializeToolpath(read([...START, 'G1 X10 Y5 E1', 'G1 X20 E1']).toolpath);
    const headerBytes = data.readUInt32LE(0);
    expect((4 + headerBytes) % 4).toBe(0);
    expect(JSON.parse(data.subarray(4, 4 + headerBytes).toString())).toEqual({
      layers: [{ z: 0.2, start: 0, count: 2 }],
      features: ['Outer wall'],
      segments: 2,
      truncated: false,
    });
    expect(data.length).toBe(4 + headerBytes + 2 * 16 + 2 + 2);
    expect(data.readFloatLE(4 + headerBytes + 8)).toBe(10);
  });
});
