// Dev-server launcher that auto-resolves ports and spawns nx serve
// FEATURE: dev-server-port-isolation

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pickFeatures } from './dev-serve-picker.mts';
import {
  applyDevelopmentLicense,
  isLicenseFlag,
  LICENSE_FLAG_NAMES,
  type LicenseRequest,
  looksLikeLicenseFlag,
  parseLicenseFlags,
} from './dev-license.mts';
import {
  discoverPlugins,
  ensureMatterToken,
  ensureSlicerToken,
  type Features,
  LICENSE_SERVER_ENABLED_ENV,
  licenseServerOffByDefault,
  loadChoices,
  MATTER_TOKEN_ENV,
  pluginsToInstall,
  preparationSteps,
  saveChoices,
  SLICER_TOKEN_ENV,
} from '../lib/dev-serve-features.mts';
import { type DevSlicer, startDevSlicer } from './dev-slicer.mts';
import { findFreePort, isPortFree } from '../lib/find-free-port.mts';

type Target = 'api' | 'frontend' | 'both';

interface LaunchOptions {
  only: Target;
  tui: boolean;
  kiosk: boolean;
  attractap: boolean;
  matter: boolean;
  slicer: boolean;
  wagoRuntime: boolean;
  plugins: string[];
  /** False with `--no-picker`: `--tui` then starts without asking what to include. */
  picker: boolean;
  /** The TEST license `--license*` asks for (scripts/dev/dev-license.mts); undefined keeps the stored one. */
  license?: LicenseRequest;
  passthroughArgs: string[];
}

interface Resolved {
  apiPort?: number;
  frontendPort?: number;
  previewPort?: number;
  matterPort?: number;
  slicerPort?: number;
  slicerUrl?: string;
}

const PORTS_FILE = join(process.cwd(), '.dev-serve-ports.json');

/** What the last `--tui` launch included, offered again by the picker (gitignored). */
const CHOICES_FILE = join(process.cwd(), '.dev-serve-choices.json');

const MATTER_HOST = '127.0.0.1';
/** Read by the Matter plugin: with a token it uses this sidecar connection instead of the stored settings. */
export const MATTER_URL_ENV = 'MATTER_SIDECAR_URL';
/** Read by the 3D Printers plugin, the same way. */
export const SLICER_URL_ENV = 'SLICER_SIDECAR_URL';

function url(port: number, host = 'localhost'): string {
  return `http://${host}:${port}`;
}

function writePortsFile(r: Resolved): void {
  const payload = {
    pid: process.pid,
    api: r.apiPort !== undefined ? { port: r.apiPort, url: url(r.apiPort) } : undefined,
    frontend: r.frontendPort !== undefined ? { port: r.frontendPort, url: url(r.frontendPort) } : undefined,
    preview: r.previewPort !== undefined ? { port: r.previewPort, url: url(r.previewPort) } : undefined,
    matterSidecar: r.matterPort !== undefined ? { port: r.matterPort, url: url(r.matterPort, MATTER_HOST) } : undefined,
    slicerSidecar: r.slicerPort !== undefined ? { port: r.slicerPort, url: r.slicerUrl } : undefined,
  };
  writeFileSync(PORTS_FILE, `${JSON.stringify(payload, null, 2)}\n`);
}

function removePortsFile(): void {
  rmSync(PORTS_FILE, { force: true });
}

export function parseArgs(argv: string[]): LaunchOptions {
  let only: Target = 'both';
  let tui = false;
  let kiosk = false;
  let attractap = false;
  let matter = false;
  let slicer = false;
  let wagoRuntime = false;
  let picker = true;
  const plugins = new Set<string>();
  const licenseFlags: string[] = [];
  const passthroughArgs: string[] = [];
  const args = argv.slice(2);
  let sawDelimiter = false;
  for (const arg of args) {
    if (sawDelimiter) {
      passthroughArgs.push(arg);
      continue;
    }
    if (arg === '--') {
      sawDelimiter = true;
      continue;
    }
    if (arg === '--tui') {
      tui = true;
      continue;
    }
    if (arg === '--with-kiosk' || arg === '--with-companion') {
      kiosk = true;
      continue;
    }
    if (arg === '--with-attractap') {
      attractap = true;
      continue;
    }
    if (arg === '--with-matter') {
      matter = true;
      continue;
    }
    if (arg === '--with-slicer') {
      slicer = true;
      continue;
    }
    if (arg === '--with-wago-runtime') {
      wagoRuntime = true;
      continue;
    }
    if (arg === '--no-picker') {
      picker = false;
      continue;
    }
    if (isLicenseFlag(arg)) {
      licenseFlags.push(arg);
      continue;
    }
    if (looksLikeLicenseFlag(arg)) {
      throw new Error(`Unknown license flag: ${arg}. The license flags are ${LICENSE_FLAG_NAMES.join(', ')}.`);
    }
    const plugin = arg.match(/^--with-plugins?=(.*)$/);
    if (plugin) {
      const names = plugin[1].split(',').map((name) => name.trim());
      if (names.some((name) => name === ''))
        throw new Error(`${arg} needs plugin names, for example --with-plugin=wago`);
      for (const name of names) plugins.add(name);
      continue;
    }
    const m = arg.match(/^--only=(.+)$/);
    if (m) {
      if (m[1] === 'api' || m[1] === 'frontend' || m[1] === 'both') {
        only = m[1] as Target;
      } else {
        throw new Error(`Invalid value for --only: "${m[1]}". Must be api, frontend, or both.`);
      }
    } else if (arg === '--only') {
      throw new Error('--only requires a value: api|frontend|both');
    } else {
      passthroughArgs.push(arg);
    }
  }
  const needsApi = kiosk || attractap || matter || slicer || wagoRuntime || plugins.size > 0 || licenseFlags.length > 0;
  if (only === 'frontend' && needsApi) {
    throw new Error(
      'Asset, plugin, sidecar and license flags require the API. Use --only=api or omit --only=frontend.',
    );
  }
  const license = parseLicenseFlags(licenseFlags);
  const names = [...plugins].sort();
  return { only, tui, kiosk, attractap, matter, slicer, wagoRuntime, plugins: names, picker, license, passthroughArgs };
}

export async function resolvePort(envName: string, defaultStart: number, label: string): Promise<number> {
  const explicit = process.env[envName];
  if (explicit !== undefined && explicit !== '') {
    const port = Number(explicit);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`${envName}="${explicit}" is not a valid port`);
    }
    if (!(await isPortFree(port))) {
      throw new Error(`${label} port ${port} (from ${envName}) is already in use. Free it or unset ${envName}.`);
    }
    return port;
  }
  return findFreePort(defaultStart, 100);
}

function banner(r: Resolved): string {
  const lines: string[] = [];
  lines.push('┌─────────────────────────────────────────────┐');
  lines.push('│ Attraccess dev servers                      │');
  if (r.apiPort !== undefined) lines.push(`│   API      → http://localhost:${String(r.apiPort).padEnd(14)}│`);
  if (r.frontendPort !== undefined) lines.push(`│   Frontend → http://localhost:${String(r.frontendPort).padEnd(14)}│`);
  if (r.previewPort !== undefined) lines.push(`│   Preview  → http://localhost:${String(r.previewPort).padEnd(14)}│`);
  if (r.matterPort !== undefined)
    lines.push(`│   Matter   → http://${MATTER_HOST}:${String(r.matterPort).padEnd(14)}│`);
  if (r.slicerUrl !== undefined) lines.push(`│   Slicer   → ${r.slicerUrl.padEnd(31)}│`);
  lines.push('└─────────────────────────────────────────────┘');
  return lines.join('\n');
}

/** Every process below `root` in `ps -A -o pid=,ppid=` output, parents before their children. */
export function descendantPids(root: number, psOutput: string): number[] {
  const children = new Map<number, number[]>();
  for (const line of psOutput.split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!Number.isInteger(pid) || !Number.isInteger(ppid)) continue;
    children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  const found: number[] = [];
  for (let queue = [root]; queue.length > 0;) {
    const next = children.get(queue.shift() as number) ?? [];
    found.push(...next);
    queue.push(...next);
  }
  return found;
}

// pnpm 12's corepack shim exits on a signal without passing it on to pnpm's native binary, so signalling only the
// child left nx and the dev servers running and holding their ports. Signal the whole tree below the child, as
// listed before the shim exits and its children are re-parented.
function signalTree(child: ReturnType<typeof spawn>, signal: NodeJS.Signals): void {
  let tree: number[] = [];
  if (child.pid && process.platform !== 'win32') {
    try {
      tree = descendantPids(child.pid, execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }));
    } catch {
      // Without ps only the direct child gets the signal, as before.
    }
  }
  child.kill(signal);
  for (const pid of tree) {
    try {
      process.kill(pid, signal);
    } catch {
      // Already gone.
    }
  }
}

/**
 * The features to start: the flags, or with `--tui` on a terminal the user's pick (offering the flags, else the last
 * pick). Undefined when the user cancels the picker.
 */
export async function chooseFeatures(options: LaunchOptions, knownPlugins: string[]): Promise<Features | undefined> {
  const fromFlags: Features = {
    kiosk: options.kiosk,
    attractap: options.attractap,
    matter: options.matter,
    slicer: options.slicer,
    wagoRuntime: options.wagoRuntime,
    plugins: options.plugins,
  };
  const unknown = options.plugins.filter((name) => !knownPlugins.includes(name));
  if (unknown.length > 0) {
    throw new Error(`Unknown plugin: ${unknown.join(', ')}. Available: ${knownPlugins.join(', ') || 'none'}.`);
  }
  if (!options.tui || !options.picker || options.only === 'frontend' || !process.stdin.isTTY) return fromFlags;
  const flagged =
    fromFlags.kiosk ||
    fromFlags.attractap ||
    fromFlags.matter ||
    fromFlags.slicer ||
    fromFlags.wagoRuntime ||
    fromFlags.plugins.length > 0;
  const initial = flagged ? fromFlags : (loadChoices(CHOICES_FILE, knownPlugins) ?? fromFlags);
  const picked = await pickFeatures(knownPlugins, initial);
  if (picked) saveChoices(CHOICES_FILE, picked);
  return picked;
}

/**
 * Gives this checkout its database in the shared dev PostgreSQL and its DATABASE_URL in .env, starting the postgres
 * service when nothing answers. Idempotent; the API runs its migrations itself at startup.
 */
export function ensureDevDatabase(env: NodeJS.ProcessEnv): void {
  const result = spawnSync(process.execPath, [join(process.cwd(), 'scripts', 'dev', 'setup-dev-database.mjs')], {
    stdio: 'inherit',
    env,
  });
  if (result.status !== 0) {
    throw new Error('Could not prepare the development database (see above). The API needs DATABASE_URL.');
  }
}

function runPreparation(args: string[], env: NodeJS.ProcessEnv, track: (child: ReturnType<typeof spawn>) => void) {
  const preparation = spawn('pnpm', ['nx', ...args], { stdio: 'inherit', env });
  track(preparation);
  return new Promise<void>((resolveStep, rejectStep) => {
    preparation.once('error', rejectStep);
    preparation.once('exit', (code, signal) => {
      if (code === 0 && !signal) resolveStep();
      else rejectStep(new Error(`Preparation failed (${signal ?? code ?? 'unknown exit'}): nx ${args.join(' ')}`));
    });
  });
}

export async function main() {
  const options = parseArgs(process.argv);
  const { only, tui, passthroughArgs } = options;
  const features = await chooseFeatures(options, discoverPlugins(process.cwd()));
  if (!features) {
    console.log('Cancelled.');
    return;
  }
  const resolved: Resolved = {};
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  const projects = only === 'both' ? ['api', 'frontend'] : [only];
  if (only === 'api' || only === 'both') {
    ensureDevDatabase(childEnv);
    // Older worktree .env files lack `LICENSE_SERVER_ENABLED=false`: without this the dev API would register at the
    // production license server. Set it in the environment or .env to connect on purpose.
    if (licenseServerOffByDefault(join(process.cwd(), '.env'), childEnv))
      childEnv[LICENSE_SERVER_ENABLED_ENV] = 'false';
    // Before plugins are prepared and the API starts: license-gated plugins then load on the first boot.
    if (options.license) {
      await applyDevelopmentLicense(options.license, {
        workspaceRoot: process.cwd(),
        env: childEnv,
        log: (line) => console.log(line),
      });
    }
  }

  // Default: streamed output (agent/CI friendly). --tui: nx interactive terminal UI.
  const outputArgs = tui ? ['--tui'] : ['--outputStyle=stream'];
  if (tui) {
    // nx auto-detects the TUI from the terminal, but that detection fails when
    // nx runs as a grandchild process (here: pnpm → node launcher → nx) even
    // with an inherited TTY, so it silently downgrades to streamed output.
    // NX_TUI=true forces it on. The terminal is still a real TTY, so it renders.
    childEnv.NX_TUI = 'true';
  }
  let child: ReturnType<typeof spawn> | undefined;
  let signalled = false;
  const forward = (sig: NodeJS.Signals) => {
    // A second Ctrl+C means the first did not stop a step that hangs: end the tree for good.
    const signal = signalled ? 'SIGKILL' : sig;
    signalled = true;
    if (child && child.exitCode === null && child.signalCode === null) signalTree(child, signal);
    // Nothing running (between steps, or the tree is gone): nothing would end the launcher otherwise.
    else process.exit(130);
  };
  process.on('SIGINT', () => forward('SIGINT'));
  process.on('SIGTERM', () => forward('SIGTERM'));

  // Assets and plugins must be in place before the API starts: it discovers plugins only at startup. They are built
  // before the ports are chosen, so another worktree starting meanwhile cannot pick the same ones.
  const plugins = pluginsToInstall(features);
  if (plugins.length > 0) console.log(`Installing plugins: ${plugins.join(', ')}`);
  for (const step of preparationSteps(features)) {
    await runPreparation([...step, ...outputArgs], childEnv, (preparation) => {
      child = preparation;
    });
  }

  if (only === 'api' || only === 'both') {
    resolved.apiPort = await resolvePort('PORT', 3000, 'API');
    childEnv.PORT = String(resolved.apiPort);
  }
  if (only === 'frontend' || only === 'both') {
    resolved.frontendPort = await resolvePort('VITE_PORT', 4200, 'Frontend');
    resolved.previewPort = await resolvePort('VITE_PREVIEW_PORT', 4300, 'Preview');
    childEnv.VITE_PORT = String(resolved.frontendPort);
    childEnv.VITE_PREVIEW_PORT = String(resolved.previewPort);
    if (resolved.apiPort !== undefined) {
      // Not `localhost`: it may resolve to ::1, where another process can hold the same port number.
      childEnv.VITE_API_PROXY_TARGET = `http://127.0.0.1:${resolved.apiPort}`;
    }
  }
  if (features.matter) {
    resolved.matterPort = await resolvePort('MATTER_SIDECAR_PORT', 8581, 'Matter sidecar');
    childEnv.MATTER_SIDECAR_PORT = String(resolved.matterPort);
    const token = ensureMatterToken(join(process.cwd(), '.env'));
    if (token) childEnv[MATTER_TOKEN_ENV] = token;
    // The API gets the sidecar connection the way a deployment provides it: the Matter plugin connects on its own and
    // shows the settings read-only (ATT-1000). The token (or MATTER_SIDECAR_AUTH_TOKEN_FILE) is shared by name.
    childEnv[MATTER_URL_ENV] = url(resolved.matterPort, MATTER_HOST);
    projects.push('matter-sidecar');
  }
  let slicer: DevSlicer | undefined;
  if (features.slicer) {
    resolved.slicerPort = await resolvePort('SLICER_SIDECAR_PORT', 8582, 'Slicer sidecar');
    const token = ensureSlicerToken(join(process.cwd(), '.env'));
    if (token) childEnv[SLICER_TOKEN_ENV] = token;
    slicer = startDevSlicer(resolved.slicerPort, childEnv);
    process.on('exit', slicer.stop);
    resolved.slicerUrl = slicer.url;
    childEnv[SLICER_URL_ENV] = slicer.url;
    if (slicer.project) projects.push(slicer.project);
  }

  console.log(banner(resolved));
  if (resolved.matterPort !== undefined) {
    console.log(
      `Matter: the API gets ${MATTER_URL_ENV}=${url(resolved.matterPort, MATTER_HOST)} and ${MATTER_TOKEN_ENV}; ` +
        'install the Matter plugin (--with-plugin=matter) and it connects without manual entry.',
    );
  }
  writePortsFile(resolved);
  process.on('exit', removePortsFile);

  const nxArgs = ['run-many', '-t', 'serve', `--projects=${projects.join(',')}`, ...outputArgs, ...passthroughArgs];
  child = spawn('pnpm', ['nx', ...nxArgs], { stdio: 'inherit', env: childEnv });
  child.on('exit', (code, signal) => {
    if (signal) {
      removePortsFile();
      // Ending by signal skips the exit handlers.
      slicer?.stop();
      process.removeAllListeners('SIGINT');
      process.removeAllListeners('SIGTERM');
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 0);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[dev-serve] ${err.message}`);
    process.exit(1);
  });
}
