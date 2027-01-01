import { readToolpath, serializeToolpath, type Toolpath } from './toolpath';
import { reduced } from './toolpath-reduce';

const read = (lines: string[], maxSegments?: number) => readToolpath(Buffer.from(lines.join('\n')), maxSegments);
const segments = ({ lines, feature }: Toolpath) =>
  Array.from({ length: feature.length }, (_, index) => [0, 1, 2, 3].map((at) => lines.at(index * 4 + at)));

const sizes = ({ width, height, feature }: Toolpath) =>
  Array.from({ length: feature.length }, (_, index) => [width.at(index), height.at(index)]);
/** The square of an outer wall around 0, 0, closed, with an infill line in it. */
const SQUARE = [
  ';TYPE:Outer wall',
  'G1 X0 Y0',
  'G1 X10 Y0 E1',
  'G1 X10 Y10 E1',
  'G1 X0 Y10 E1',
  'G1 X0 Y0 E1',
  ';TYPE:Sparse infill',
  'G1 X1 Y1',
  'G1 X9 Y9 E1',
];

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
    expect(ends).toHaveLength(9);
    expect(ends.at(-1)?.slice(2)).toEqual([0, 10]);
    for (const [fromX, fromY, x, y] of ends) {
      expect(Math.hypot(x, y)).toBeCloseTo(10, 4);
      // Where a straight piece is furthest from the arc.
      expect(Math.hypot((x + fromX) / 2, (y + fromY) / 2)).toBeGreaterThan(9.95);
    }
    expect(segments(read([...START, 'G1 X10 Y0', 'G2 X0 Y10 I-10 J0 E1']).toolpath)).toHaveLength(27);
    expect(segments(read([...START, 'G1 X10 Y0', 'G2 X10 Y0 I-10 J0 E1']).toolpath)).toHaveLength(36);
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

  it.each([
    ['Bambu', '; LINE_WIDTH: 0.42', '; LAYER_HEIGHT: 0.28', '; LINE_WIDTH: 0.62'],
    ['other printers', ';WIDTH:0.42', ';HEIGHT:0.28', ';WIDTH:0.62'],
  ])('reads how wide and high the lines of %s are', (_name, width, height, wider) => {
    const { toolpath } = read([...START, width, height, 'G1 X10 E1', wider, 'G1 X20 E1', ';WIDTH:0', 'G1 X30 E1']);
    expect(sizes(toolpath)).toEqual([
      [42, 28],
      [62, 28],
      [62, 28],
    ]);
  });

  it('takes the height from the layers and a usual width when the file does not tell them', () => {
    const { toolpath } = read([
      ...START,
      'G1 X10 E1',
      ';LAYER_CHANGE',
      ';Z:0.35',
      'G1 X20 E1',
      ';LAYER_CHANGE',
      ';Z:9',
      'G1 X30 E1',
    ]);
    // The gap up to 9 mm is no layer: the last known height stays.
    expect(sizes(toolpath)).toEqual([
      [45, 20],
      [45, 15],
      [45, 15],
    ]);
  });

  it('joins only what is straight, first by amounts nobody sees', () => {
    const steps = Array.from({ length: 100 }, (_, index) => `G1 X${(index + 1) / 10} E1`);
    const fine = read([...START, ...steps, 'G1 X10 Y5 E1', 'G1 X10 Y0 E1']).toolpath;
    expect(reduced(fine, 102)).toBe(fine);
    const { feature, lines } = reduced(fine, 101);
    expect(feature.length).toBe(5);
    // The corner and the way back keep their ends.
    expect([lines.at(4 * 2 + 2), lines.at(4 * 3 + 3), lines.at(4 * 4 + 3)]).toEqual([10, 5, 0]);
  });

  it('merges walls also when a few bridges are high', () => {
    const layers = Array.from({ length: 20 }, (_, index) => [';LAYER_CHANGE', `;Z:${(index + 1) / 5}`, ...SQUARE]);
    const bridge = [';TYPE:Bridge', ';HEIGHT:2.4', 'G1 X0 Y5', 'G1 X10 Y5 E1'];
    const path = read(['M83', ';HEIGHT:0.2', ...layers.flat(), ...bridge]).toolpath;
    const small = reduced(path, 30);
    expect(small.truncated).toBe(false);
    expect(small.layers.at(-1)?.count).toBeGreaterThan(0);
  });

  it('keeps walls closed by drawing fewer but higher layers, and the infill coarser than the walls', () => {
    const layers = Array.from({ length: 12 }, (_, index) => [';LAYER_CHANGE', `;Z:${(index + 1) / 5}`, ...SQUARE]);
    const path = read(['M83', ';HEIGHT:0.2', ...layers.flat()]).toolpath;
    expect(path.feature.length).toBe(60);
    for (const limit of [50, 30, 14, 6]) {
      const small = reduced(path, limit);
      expect(small.feature.length).toBeLessThanOrEqual(limit);
      expect(small.truncated).toBe(false);
      expect(small.layers.map(({ z }) => z)).toEqual(path.layers.map(({ z }) => z));
      const at = (layer: number, feature: number) => {
        const { start, count } = small.layers[layer];
        return Array.from({ length: count }, (_, index) => start + index).filter(
          (index) => small.feature.at(index) === feature,
        );
      };
      let covered = 0;
      small.layers.forEach((_, index) => {
        const walls = at(index, 0);
        if (walls.length === 0) return;
        // All four sides, and as high as the layers left out below.
        expect(walls).toHaveLength(4);
        const height = small.height.at(walls[0]) / 100;
        expect(covered + height).toBeCloseTo((index + 1) / 5, 5);
        covered += height;
      });
      expect(covered).toBeCloseTo(2.4, 5);
    }
  });

  /** The outer wall of a square from `from` to `to`, starting at another corner and cut differently in odd layers. */
  const wall = (from: number, to: number, layer = 0) => {
    const corners = [`X${from} Y${from}`, `X${to} Y${from}`, `X${to} Y${to}`, `X${from} Y${to}`];
    const [first, ...others] = layer % 2 ? [...corners.slice(2), ...corners.slice(0, 2)] : corners;
    const cut = layer % 2 ? [`G1 X${to - 3} Y${to} E1`] : [];
    return [';TYPE:Outer wall', `G1 ${first}`, ...cut, ...[...others, first].map((corner) => `G1 ${corner} E1`)];
  };
  const wallsOf = (count: number, inLayer: (layer: number) => string[]) =>
    read([
      'M83',
      ';HEIGHT:0.2',
      ...Array.from({ length: count }, (_, at) => [';LAYER_CHANGE', `;Z:${(at + 1) / 5}`, ...inLayer(at + 1)]).flat(),
    ]).toolpath;

  it.each([
    ['a lower body beside a higher one', 100, 120],
    ['a terrace around a tower', -5, 15],
  ])('draws walls up to where they end: %s', (_name, from, to) => {
    for (const height of [11, 12, 13, 14, 15]) {
      const path = wallsOf(24, (layer) => [...wall(0, 10, layer), ...(layer <= height ? wall(from, to, layer) : [])]);
      for (const limit of [120, 80, 50, 30]) {
        const small = reduced(path, limit);
        expect(small.feature.length).toBeLessThanOrEqual(limit);
        expect(small.truncated).toBe(false);
        // The side at the right of each: drawn from the plate to its top, without a gap.
        for (const [x, top] of [
          [10, 24],
          [to, height],
        ]) {
          const drawn = new Set<number>();
          small.layers.forEach(({ start, count }, index) => {
            for (let i = start; i < start + count; i++)
              if (small.lines.at(i * 4) === x && small.lines.at(i * 4 + 2) === x)
                for (let below = 0; below < small.height.at(i) / 20; below++) drawn.add(index + 1 - below);
          });
          expect([...drawn].sort((a, b) => a - b)).toEqual(Array.from({ length: top }, (_, index) => index + 1));
        }
      }
    }
  });

  it('keeps no more of a sloped wall than of an upright one', () => {
    const sloped = wallsOf(24, (layer) => wall(layer / 5, 40 - layer / 5));
    const upright = wallsOf(24, () => wall(0, 40));
    for (const limit of [70, 50, 20])
      expect(reduced(sloped, limit).feature.length).toBe(reduced(upright, limit).feature.length);
  });

  it('rather ends walls too low than stops the picture', () => {
    // No wall is above another one, so keeping all that end would leave nothing out.
    const stairs = wallsOf(24, (layer) => wall(layer * 20, layer * 20 + 10));
    const small = reduced(stairs, 30);
    expect(small.feature.length).toBeLessThanOrEqual(30);
    expect(small.truncated).toBe(false);
    expect(small.layers.at(-1)?.count).toBe(4);
  });

  it('keeps top surfaces in their layer and stops the picture only when nothing else helps', () => {
    const top = [';TYPE:Top surface', 'G1 X0 Y5', 'G1 X10 Y5 E1'];
    const layers = Array.from({ length: 10 }, (_, index) => [
      ';LAYER_CHANGE',
      `;Z:${(index + 1) / 5}`,
      ...SQUARE,
      ...(index === 4 ? top : []),
    ]);
    const path = read(['M83', ...layers.flat()]).toolpath;
    const small = reduced(path, 12);
    const surface = small.features.indexOf('Top surface');
    const kept = Array.from({ length: small.feature.length }, (_, index) => index).filter(
      (index) => small.feature.at(index) === surface,
    );
    expect(kept.map((index) => small.height.at(index))).toEqual([20]);
    const { start, count } = small.layers[4];
    expect(kept[0] >= start && kept[0] < start + count).toBe(true);

    const none = reduced(path, 2);
    expect(none.feature.length).toBe(2);
    expect(none.truncated).toBe(true);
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
    expect(data.length).toBe(4 + headerBytes + 2 * 16 + 2 * 4);
    expect(data.readFloatLE(4 + headerBytes + 8)).toBe(10);
    // Kind, spool, width and height, two bytes each.
    expect([...data.subarray(4 + headerBytes + 32)]).toEqual([0, 0, 0, 0, 45, 45, 20, 20]);
  });
});
