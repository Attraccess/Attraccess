// One slice: write the profiles and the plate into a folder of its own, run OrcaSlicer, hand back what it wrote.
import type { SliceHeader } from '@attraccess/slicer-contract';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ApiError } from './api-error';
import { checkPlate, extractEntry, readEntry } from './archive';
import type { SidecarConfig } from './config';
import { runOrca } from './orca';
import type { Profiles } from './profiles';

export interface SliceResult {
  /** The sliced file inside the job's folder. */
  path: string;
  size: number;
  warnings: string[];
}

const MAX_FILAMENTS = 32;
const PLATE_GCODE = 'Metadata/plate_1.gcode';

export function checkHeader(header: SliceHeader): SliceHeader {
  const { limits, filaments } = header ?? {};
  const positive = (value: unknown) => Number.isInteger(value) && (value as number) > 0;
  if (
    !header?.machine ||
    !header.process ||
    !Array.isArray(filaments) ||
    filaments.length === 0 ||
    filaments.length > MAX_FILAMENTS ||
    !filaments.every((filament) => filament && typeof filament === 'object') ||
    (header.output !== '3mf' && header.output !== 'gcode') ||
    !positive(limits?.timeoutSeconds) ||
    !positive(limits?.maxUnpackedBytes) ||
    !positive(limits?.maxTriangles)
  )
    throw new ApiError('bad_request', 'The slice request is not complete.');
  return header;
}

async function writeProfiles(header: SliceHeader, profiles: Profiles, dir: string) {
  const write = async (name: string, content: unknown) => {
    await writeFile(join(dir, name), JSON.stringify(content));
    return name;
  };
  const machine = await write('machine.json', await profiles.resolve('machine', header.machine));
  const processFile = await write('process.json', await profiles.resolve('process', header.process));
  const filaments: string[] = [];
  for (const [index, filament] of header.filaments.entries())
    filaments.push(await write(`filament${index}.json`, await profiles.resolve('filament', filament)));
  return { machine, processFile, filaments };
}

interface OrcaResult {
  return_code?: number;
  error_string?: string;
  warnings?: unknown[];
}

async function warningsOf(result: OrcaResult, sliced: string): Promise<string[]> {
  const found = new Set<string>();
  for (const warning of result.warnings ?? []) {
    const text = typeof warning === 'string' ? warning : (warning as { msg?: string })?.msg;
    if (text) found.add(String(text));
  }
  const info = (await readEntry(sliced, 'Metadata/slice_info.config', 4 * 1024 * 1024)) ?? '';
  for (const [, message] of info.matchAll(/<warning\s[^>]*\bmsg="([^"]*)"/g)) found.add(message);
  return [...found].slice(0, 10).map((text) => text.slice(0, 200));
}

export async function slice(
  header: SliceHeader,
  plate: string,
  dir: string,
  { config, profiles, signal }: { config: SidecarConfig; profiles: Profiles; signal: AbortSignal },
): Promise<SliceResult> {
  await checkPlate(plate, header.limits);
  const files = await writeProfiles(header, profiles, dir);
  const out = join(dir, 'out');
  await mkdir(out);
  const output = 'out.gcode.3mf';
  const run = await runOrca(
    config.orcaPath,
    [
      '--load-settings',
      `${files.machine};${files.processFile}`,
      '--load-filaments',
      files.filaments.join(';'),
      // The plate is arranged in Attraccess: every object stays where it was put.
      '--arrange',
      '0',
      '--slice',
      '0',
      '--outputdir',
      'out',
      '--export-3mf',
      output,
      plate,
    ],
    dir,
    { timeoutMs: header.limits.timeoutSeconds * 1000, signal },
  );
  if (run.stopped === 'timeout') throw new ApiError('timeout', 'Slicing took too long and was stopped.');
  if (run.stopped) throw new ApiError('slicer_failed', 'Slicing was cancelled.');
  const result = await readFile(join(out, 'result.json'), 'utf8')
    .then((text) => JSON.parse(text) as OrcaResult)
    .catch(() => ({}) as OrcaResult);
  const sliced = join(out, output);
  const exists = await stat(sliced).catch(() => null);
  if (run.exitCode !== 0 || !exists) {
    const message = (result.error_string ?? 'The slicer stopped unexpectedly.').split(dir).join('');
    throw new ApiError('slicer_failed', message.slice(0, 300), result.return_code);
  }
  const warnings = await warningsOf(result, sliced);
  if (header.output === '3mf') return { path: sliced, size: exists.size, warnings };
  const gcode = join(out, 'out.gcode');
  if (!(await extractEntry(sliced, PLATE_GCODE, gcode)))
    throw new ApiError('slicer_failed', 'The slicer wrote no G-code.');
  return { path: gcode, size: (await stat(gcode)).size, warnings };
}
