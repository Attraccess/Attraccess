import { writeZip } from '@attraccess/slicer-contract';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SidecarConfig } from './config';
import { checkCubes, checkGrams, filamentGrams, outerWalls } from './smoke-checks';
import { runSmoke, type SmokeJob } from './smoke-run';
import type { Cube } from './testing/cube';
import { writeFakeOrca, writeProfiles } from './testing/fixtures';

const CUBES: Cube[] = [
  { x: 30, y: 40, extruder: 1 },
  { x: 80, y: 60, extruder: 2 },
];

/** The outer wall of each cube, as OrcaSlicer writes it, between lines that must not count. */
const gcodeOf = (cubes: readonly Cube[]) =>
  cubes
    .map(
      ({ x, y, extruder }) => `T${extruder - 1}
; FEATURE: Prime tower
G1 X150 Y150 E2
; FEATURE: Outer wall
G1 X${x + 0.2} Y${y + 0.2} F9000
G1 X${x + 19.8} E.6
G1 Y${y + 19.8} E.6 ; to X500
G1 X${x + 0.2} E.6
G1 Y${y + 0.2} E.6
G1 X0 Y0 E-.8
;TYPE:Sparse infill
G1 X170 Y170 E1
T1000`,
    )
    .join('\n');

const INFO = '<filament id="1" used_m="0.5" used_g="1.49"/><filament id="2" used_m="0.5" used_g="1.61"/>';

describe('smoke checks', () => {
  it('finds what each filament encloses with outer walls', () => {
    expect(outerWalls(gcodeOf(CUBES))).toEqual(
      new Map([
        [1, { minX: 30.2, minY: 40.2, maxX: 49.8, maxY: 59.8 }],
        [2, { minX: 80.2, minY: 60.2, maxX: 99.8, maxY: 79.8 }],
      ]),
    );
  });

  it('accepts the cubes only where they stand and with their filament', () => {
    const gcode = gcodeOf(CUBES);
    expect(() => checkCubes(gcode, CUBES)).not.toThrow();
    expect(() => checkCubes(gcode, [{ ...CUBES[0], x: 31 }, CUBES[1]])).toThrow('The cube of filament 1');
    expect(() => checkCubes(gcode, [{ ...CUBES[0], y: 39 }, CUBES[1]])).toThrow('The cube of filament 1');
    const swapped = CUBES.map((cube) => ({ ...cube, extruder: 3 - cube.extruder }));
    expect(() => checkCubes(gcode, swapped)).toThrow('The cube of filament 2');
    expect(() => checkCubes(gcodeOf([CUBES[0]]), CUBES)).toThrow('1 filaments print outer walls, not 2.');
  });

  it('wants grams for each filament', () => {
    expect(filamentGrams(INFO)).toEqual(
      new Map([
        [1, 1.49],
        [2, 1.61],
      ]),
    );
    expect(() => checkGrams(INFO, CUBES)).not.toThrow();
    expect(() => checkGrams(INFO.replace('1.61', '0.00'), CUBES)).toThrow('filament 2');
    expect(() => checkGrams('<config/>', CUBES)).toThrow('filament 1');
  });
});

describe('smoke run', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'slicer-smoke-spec-'));
    await writeProfiles(join(root, 'profiles'));
    await mkdir(join(root, 'temp'));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  const job = (output: '3mf' | 'gcode', cubes: Cube[]): SmokeJob => ({
    header: {
      machine: { vendor: 'BBL', name: 'Mini 0.4 nozzle' },
      process: { vendor: 'BBL', name: 'Standard @Mini' },
      filaments: cubes.map(() => ({ vendor: 'BBL', name: 'PLA @Mini' })),
      output,
      limits: { timeoutSeconds: 30, maxUnpackedBytes: 1024 * 1024, maxTriangles: 1000 },
    },
    cubes,
  });
  const run = async (jobs: SmokeJob[], entries: Record<string, string>) => {
    const sliced = writeZip(Object.entries(entries).map(([name, data]) => ({ name: `Metadata/${name}`, data })));
    const config: SidecarConfig = {
      token: 'x'.repeat(40),
      host: '127.0.0.1',
      port: 0,
      allowedHosts: [],
      tls: false,
      orcaPath: await writeFakeOrca(root, 'ok', sliced),
      profilesDir: join(root, 'profiles'),
      orcaVersion: '2.5.4',
      tempDir: join(root, 'temp'),
      maxConcurrent: 1,
    };
    const lines: string[] = [];
    await runSmoke(config, jobs, (message) => lines.push(message));
    return lines;
  };

  it('slices every job and leaves nothing behind', async () => {
    const jobs = [job('3mf', CUBES), job('gcode', CUBES)];
    const lines = await run(jobs, { 'plate_1.gcode': gcodeOf(CUBES), 'slice_info.config': INFO });
    expect(lines.filter((line) => /filament\(s\): \d+ bytes$/.test(line))).toHaveLength(2);
    const left = await readdir(join(root, 'temp'));
    expect(left.filter((name) => name.startsWith('slicer-smoke-'))).toEqual([]);
  });

  it('names the job whose result is wrong', async () => {
    const gcode = { 'plate_1.gcode': gcodeOf(CUBES) };
    await expect(run([job('3mf', CUBES)], gcode)).rejects.toThrow(
      'Mini 0.4 nozzle, 2 filament(s): The sliced file has no Metadata/slice_info.config.',
    );
    await expect(run([job('3mf', CUBES)], { ...gcode, 'slice_info.config': '<config/>' })).rejects.toThrow(
      'No grams are listed for filament 1.',
    );
    await expect(run([job('gcode', [CUBES[0]])], gcode)).rejects.toThrow('2 filaments print outer walls, not 1.');
    const unknown = job('gcode', CUBES);
    unknown.header.process = { name: 'nothing' };
    await expect(run([unknown], gcode)).rejects.toThrow('HTTP 422');
  });
});
