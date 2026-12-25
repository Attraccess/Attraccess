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
};

export async function writeProfiles(dir: string): Promise<void> {
  for (const [path, content] of Object.entries(PROFILES)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), JSON.stringify(content));
  }
}

const RESULT = writeZip([
  { name: 'Metadata/plate_1.gcode', data: '; printer_model = Mini\nG1 X1 Y1 E1\n' },
  { name: 'Metadata/slice_info.config', data: '<config><plate><warning msg="nozzle_hot"/></plate></config>' },
]);

/**
 * An executable that behaves like OrcaSlicer's command line. `behaviour`: `ok`, `off_bed` (result.json with -52) or
 * `hang` (never ends and starts a child of its own).
 */
export async function writeFakeOrca(dir: string, behaviour: 'ok' | 'off_bed' | 'hang'): Promise<string> {
  const path = join(dir, `orca-${behaviour}.js`);
  const scripts = {
    ok: `const args = process.argv.slice(2);
const out = args[args.indexOf('--outputdir') + 1];
fs.writeFileSync(out + '/' + args[args.indexOf('--export-3mf') + 1], Buffer.from('${RESULT.toString('base64')}', 'base64'));
fs.writeFileSync(out + '/result.json', JSON.stringify({ return_code: 0, warnings: [] }));
fs.writeFileSync('${join(dir, 'last-run.json')}', JSON.stringify({ args, env: process.env,
  process: JSON.parse(fs.readFileSync('process.json')), machine: JSON.parse(fs.readFileSync('machine.json')) }));`,
    off_bed: `fs.writeFileSync('out/result.json', JSON.stringify({ return_code: -52, error_string: 'Over the edge of ' + process.cwd() + '.' }));
process.exit(204);`,
    hang: `const child = require('node:child_process').spawn('sleep', ['60'], { stdio: 'ignore' });
fs.writeFileSync('${join(dir, 'hang.pid')}', String(child.pid));
setInterval(() => {}, 1000);`,
  };
  await writeFile(path, `#!${process.execPath}\nconst fs = require('node:fs');\n${scripts[behaviour]}\n`);
  await chmod(path, 0o755);
  return path;
}
