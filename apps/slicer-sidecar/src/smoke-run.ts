// The jobs of the smoke test and how they go through the sidecar's interface.
import { encodeSliceRequest, SLICER_PATHS, type SliceHeader } from '@attraccess/slicer-contract';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readEntry } from './archive';
import type { SidecarConfig } from './config';
import { createSidecar } from './server';
import { checkCubes, checkGrams } from './smoke-checks';
import { cubePlate, type Cube } from './testing/cube';

export interface SmokeJob {
  header: SliceHeader;
  cubes: Cube[];
}

const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const limits = { timeoutSeconds: 600, maxUnpackedBytes: MAX_ENTRY_BYTES, maxTriangles: 100_000 };

const A1_MINI = { vendor: 'BBL', name: 'Bambu Lab A1 mini 0.4 nozzle' };
const A1_MINI_PROCESS = { vendor: 'BBL', name: '0.20mm Standard @BBL A1M' };
const A1_MINI_PLA = { vendor: 'BBL', name: 'Bambu PLA Basic @BBL A1M' };

export const SMOKE_JOBS: SmokeJob[] = [
  {
    header: {
      machine: A1_MINI,
      process: A1_MINI_PROCESS,
      filaments: [A1_MINI_PLA],
      output: '3mf',
      limits,
    },
    cubes: [{ x: 80, y: 80, extruder: 1 }],
  },
  {
    header: {
      machine: A1_MINI,
      // As the plugin's plan.ts writes them for more than one filament.
      process: {
        ...A1_MINI_PROCESS,
        overrides: { enable_prime_tower: '1', wipe_tower_x: ['130'], wipe_tower_y: ['130'] },
      },
      filaments: [
        { ...A1_MINI_PLA, overrides: { filament_colour: ['#FFFFFF'] } },
        { ...A1_MINI_PLA, overrides: { filament_colour: ['#000000'] } },
      ],
      output: '3mf',
      limits,
    },
    cubes: [
      { x: 30, y: 40, extruder: 1 },
      { x: 80, y: 60, extruder: 2 },
    ],
  },
  {
    header: {
      machine: { vendor: 'Prusa', name: 'Prusa MK4S 0.4 nozzle' },
      process: { vendor: 'Prusa', name: '0.20mm SPEED @MK4S 0.4' },
      filaments: [{ vendor: 'Prusa', name: 'Generic PLA @Prusa MK4S' }],
      output: 'gcode',
      limits,
    },
    cubes: [{ x: 80, y: 80, extruder: 1 }],
  },
];

async function sliceJob(url: string, token: string, { header, cubes }: SmokeJob): Promise<Buffer> {
  const response = await fetch(`${url}${SLICER_PATHS.slice}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: new Uint8Array(encodeSliceRequest(header, cubePlate(cubes))),
  });
  const body = Buffer.from(await response.arrayBuffer());
  if (!response.ok) throw new Error(`HTTP ${response.status} ${body.toString('utf8')}`);
  return body;
}

async function checkArchive(path: string, cubes: readonly Cube[]): Promise<void> {
  const entry = async (name: string) => {
    const text = await readEntry(path, name, MAX_ENTRY_BYTES);
    if (text === null) throw new Error(`The sliced file has no ${name}.`);
    return text;
  };
  checkCubes(await entry('Metadata/plate_1.gcode'), cubes);
  checkGrams(await entry('Metadata/slice_info.config'), cubes);
}

/** Slices every job and throws at the first result that is not what was asked for. */
export async function runSmoke(config: SidecarConfig, jobs: SmokeJob[], log: (message: string) => void): Promise<void> {
  const sidecar = createSidecar(config, log);
  const url = `http://127.0.0.1:${await sidecar.start()}`;
  const dir = await mkdtemp(join(config.tempDir, 'slicer-smoke-'));
  try {
    for (const job of jobs) {
      const name = `${job.header.machine.name}, ${job.cubes.length} filament(s)`;
      try {
        const sliced = await sliceJob(url, config.token, job);
        if (job.header.output === '3mf') {
          const path = join(dir, 'sliced.3mf');
          await writeFile(path, sliced);
          await checkArchive(path, job.cubes);
        } else checkCubes(sliced.toString('utf8'), job.cubes);
        log(`${name}: ${sliced.length} bytes`);
      } catch (error) {
        throw new Error(`${name}: ${error instanceof Error ? error.message : error}`, { cause: error });
      }
    }
  } finally {
    await sidecar.stop();
    await rm(dir, { recursive: true, force: true });
  }
}
