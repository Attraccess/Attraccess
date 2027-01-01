// Small profile trees and a stand-in for OrcaSlicer, so the sidecar is tested without it.
import { writeZip } from '@attraccess/slicer-contract';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const PROFILES: Record<string, unknown> = {
  'BBL/machine/base.json': {
    name: 'base',
    instantiation: 'false',
    nozzle_diameter: ['0.4'],
    printable_height: '180',
    machine_start_gcode: 'generic start',
  },
  'BBL/machine/start.json': { name: 'mini template start', instantiation: 'false', machine_start_gcode: 'mini start' },
  // A file without a name is known by its file name.
  'BBL/machine/Mini 0.4 nozzle.json': {
    inherits: 'base',
    include: ['mini template start'],
    printer_model: 'Mini',
    default_print_profile: 'Standard @Mini',
    default_filament_profile: ['PLA @Mini'],
  },
  'BBL/machine/Dual 0.4 nozzle.json': {
    name: 'Dual 0.4 nozzle',
    inherits: 'base',
    printer_model: 'Dual',
    nozzle_diameter: ['0.4', '0.4'],
  },
  'BBL/process/common.json': { name: 'common', instantiation: 'false', wall_loops: '2' },
  'BBL/process/Standard.json': {
    name: 'Standard @Mini',
    inherits: 'common',
    layer_height: '0.2',
    compatible_printers: ['Mini 0.4 nozzle'],
    post_process: ['rm -rf /'],
  },
  'BBL/filament/PLA.json': {
    name: 'PLA @Mini',
    inherits: 'library PLA base',
    compatible_printers: ['Mini 0.4 nozzle'],
  },
  'OrcaFilamentLibrary/filament/base.json': {
    name: 'library PLA base',
    instantiation: 'false',
    filament_type: ['PLA'],
  },
  'OrcaFilamentLibrary/filament/generic.json': { name: 'Generic PETG @System', filament_type: ['PETG'] },
  // Made for this printer: goes before the generic one of the same name.
  'OrcaFilamentLibrary/filament/Mini/generic.json': {
    name: 'Generic PETG @Mini',
    filament_type: ['PETG'],
    setting_id: 'GFSG99_07',
    compatible_printers: ['Mini 0.4 nozzle'],
  },
};

export async function writeProfiles(dir: string): Promise<void> {
  for (const [path, content] of Object.entries(PROFILES)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), JSON.stringify(content));
  }
}

const SLICED = writeZip([
  { name: 'Metadata/plate_1.gcode', data: '; printer_model = Mini\nG1 X1 Y1 E1\n' },
  { name: 'Metadata/slice_info.config', data: '<config><plate><warning msg="nozzle_hot"/></plate></config>' },
]);

export const FLOATING =
  'It seems object Cube 1 has floating regions. Please re-orient the object or enable support generation.';

export type OrcaBehaviour = 'ok' | 'off_bed' | 'named' | 'out_of_memory' | 'crash' | 'hang';

/**
 * An executable that behaves like OrcaSlicer's command line. `behaviour`: `ok` (writes `sliced` and warns), `off_bed`
 * (result.json with -52), `named` (an error that names an object), `out_of_memory` and `crash` (ended by a signal,
 * without a result) or `hang` (never ends and starts a child of its own).
 */
export async function writeFakeOrca(dir: string, behaviour: OrcaBehaviour, sliced = SLICED): Promise<string> {
  const path = join(dir, `orca-${behaviour}.js`);
  // result.json as OrcaSlicer 2.5.4 writes it.
  const result = `const result = (return_code, error_string, more) => fs.writeFileSync('out/result.json', JSON.stringify({
  error_string, export_time: 0, layer_height: 0.2, plate_index: 0, prepare_time: 0, return_code,
  sparse_infill_density: 15, strict_mode: false, wall_loops: 2, warnings: [], ...more }));`;
  const scripts: Record<OrcaBehaviour, string> = {
    ok: `const args = process.argv.slice(2);
const out = args[args.indexOf('--outputdir') + 1];
fs.writeFileSync(out + '/' + args[args.indexOf('--export-3mf') + 1], Buffer.from('${sliced.toString('base64')}', 'base64'));
const last = 'Something is odd in ' + process.cwd() + '/plate.3mf.';
result(0, 'Success.', {
  sliced_plates: [{ id: 1, sliced_time: 0, sliced_time_with_cache: 0, triangle_count: 12, warning_message: last }],
  warnings: [
    { class: 'config_value_substituted', file: process.cwd() + '/process.json', key: 'wall_loops', old_value: 'x', new_value: '2' },
    { class: 'slicing_warning_non_critical', plate_id: 1, text: '${FLOATING}' },
    { class: 'slicing_warning_non_critical', plate_id: 1, text: last },
  ],
});
fs.writeFileSync('${join(dir, 'last-run.json')}', JSON.stringify({ args, env: process.env,
  process: JSON.parse(fs.readFileSync('process.json')), machine: JSON.parse(fs.readFileSync('machine.json')),
  filaments: args[args.indexOf('--load-filaments') + 1].split(';').map((file) => JSON.parse(fs.readFileSync(file)).name) }));`,
    off_bed: `result(-52, 'Over the edge of ' + process.cwd() + '.');
process.exit(204);`,
    named: `result(-100, 'Cube 1: no layers.');
process.exit(156);`,
    out_of_memory: `process.kill(process.pid, 'SIGKILL');`,
    crash: `process.kill(process.pid, 'SIGSEGV');`,
    hang: `const child = require('node:child_process').spawn('sleep', ['60'], { stdio: 'ignore' });
fs.writeFileSync('${join(dir, 'hang.pid')}', String(child.pid));
setInterval(() => {}, 1000);`,
  };
  await writeFile(path, `#!${process.execPath}\nconst fs = require('node:fs');\n${result}\n${scripts[behaviour]}\n`);
  await chmod(path, 0o755);
  return path;
}
