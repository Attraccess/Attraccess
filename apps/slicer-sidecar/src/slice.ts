// One slice: write the profiles and the plate into a folder of its own, run OrcaSlicer, hand back what it wrote.
import type { SliceHeader } from '@attraccess/slicer-contract';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ApiError } from './api-error';
import { checkPlate, extractEntry, readEntry } from './archive';
import type { SidecarConfig } from './config';
import { runOrca, type RunResult } from './orca';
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

/** What OrcaSlicer writes into result.json (`record_exit_reson` in its OrcaSlicer.cpp), as far as it is read here. */
interface OrcaResult {
  return_code?: number;
  error_string?: string;
  /** `text` for a warning about the plate; the other fields for a profile value it could not read. */
  warnings?: { class?: string; text?: string; key?: string; old_value?: string; new_value?: string }[];
  sliced_plates?: { warning_message?: string }[];
}

/** OrcaSlicer's own codes (CLI_OUT_OF_MEMORY and CLI_SLICING_ERROR in its Utils.hpp). */
const OUT_OF_MEMORY = -14;
const SLICING_ERROR = -100;

const readResult = (out: string): Promise<OrcaResult> =>
  readFile(join(out, 'result.json'), 'utf8')
    .then((text) => JSON.parse(text) as OrcaResult)
    .catch(() => ({}));

/** Profile values OrcaSlicer replaced: a matter for whoever runs the sidecar, not for the person who slices. */
function logSubstitutions(result: OrcaResult, log: (message: string) => void): void {
  for (const warning of result.warnings ?? []) {
    if (warning.class !== 'config_value_substituted') continue;
    const [before, after] = [warning.old_value, warning.new_value].map((value) => String(value).slice(0, 100));
    log(`OrcaSlicer cannot read "${before}" for ${warning.key} and used "${after}".`);
  }
}

async function warningsOf(result: OrcaResult, sliced: string, dir: string): Promise<string[]> {
  const info = (await readEntry(sliced, 'Metadata/slice_info.config', 4 * 1024 * 1024)) ?? '';
  const texts = [
    ...(result.warnings ?? []).map((warning) => warning.text),
    ...(result.sliced_plates ?? []).map((plate) => plate.warning_message),
    ...[...info.matchAll(/<warning\s[^>]*\bmsg="([^"]*)"/g)].map(([, message]) => message),
  ]
    .map((text) => (text ?? '').split(dir).join('').trim())
    .filter(Boolean);
  // By characters: half a surrogate pair cannot be put into the response header.
  return [...new Set(texts)].slice(0, 10).map((text) => [...text].slice(0, 200).join(''));
}

/** Why OrcaSlicer wrote no sliced file. */
function failureOf(run: RunResult, result: OrcaResult, dir: string): ApiError {
  // The memory limit kills without a word; 137 is how a shell in between reports it.
  if (result.return_code === undefined && (run.killedBy === 'SIGKILL' || run.exitCode === 137))
    return new ApiError('slicer_failed', 'The slicer ran out of memory and was stopped.', OUT_OF_MEMORY);
  const unexpected = `The slicer stopped unexpectedly${run.killedBy ? ` (${run.killedBy})` : ''}.`;
  const message = (result.error_string ?? unexpected).split(dir).join('').slice(0, 300);
  // Only this error names objects of the model.
  const logged = result.return_code === SLICING_ERROR ? 'OrcaSlicer could not slice the model.' : message;
  return new ApiError('slicer_failed', message, result.return_code, logged);
}

export async function slice(
  header: SliceHeader,
  plate: string,
  dir: string,
  {
    config,
    profiles,
    log,
    signal,
  }: { config: SidecarConfig; profiles: Profiles; log: (message: string) => void; signal: AbortSignal },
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
  const result = await readResult(out);
  logSubstitutions(result, log);
  const sliced = join(out, output);
  const exists = await stat(sliced).catch(() => null);
  if (run.exitCode !== 0 || !exists) throw failureOf(run, result, dir);
  const warnings = await warningsOf(result, sliced, dir);
  if (header.output === '3mf') return { path: sliced, size: exists.size, warnings };
  const gcode = join(out, 'out.gcode');
  if (!(await extractEntry(sliced, PLATE_GCODE, gcode)))
    throw new ApiError('slicer_failed', 'The slicer wrote no G-code.');
  return { path: gcode, size: (await stat(gcode)).size, warnings };
}
