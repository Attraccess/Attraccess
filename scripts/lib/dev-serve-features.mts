// Optional parts of a `pnpm serve` launch: API assets, the Matter and slicer sidecars and dev-installed plugins.

import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Features {
  kiosk: boolean;
  attractap: boolean;
  /** Runs the Matter sidecar next to the API and installs the Matter plugin. */
  matter: boolean;
  /** Runs the slicer sidecar and installs the 3D Printers plugin. */
  slicer: boolean;
  /** Rebuilds the WAGO CC100 runtime, installs it into the API's storage and installs the WAGO plugin. */
  wagoRuntime: boolean;
  /** Plugin directory names under `apps/plugins` to build and install before the API starts. */
  plugins: string[];
}

export const NO_FEATURES: Features = {
  kiosk: false,
  attractap: false,
  matter: false,
  slicer: false,
  wagoRuntime: false,
  plugins: [],
};

export const MATTER_PLUGIN = 'matter';
export const SLICER_PLUGIN = 'printers';
export const WAGO_PLUGIN = 'wago';

export const SLICER_TOKEN_ENV = 'SLICER_SIDECAR_AUTH_TOKEN';
export const SLICER_TOKEN_FILE_ENV = 'SLICER_SIDECAR_AUTH_TOKEN_FILE';

export const MATTER_TOKEN_ENV = 'MATTER_SIDECAR_AUTH_TOKEN';

/** The sidecar refuses to start when both this and {@link MATTER_TOKEN_ENV} are set. */
export const MATTER_TOKEN_FILE_ENV = 'MATTER_SIDECAR_AUTH_TOKEN_FILE';

/** Plugin directories under `apps/plugins` whose project has an `install-dev` target. */
export function discoverPlugins(workspaceRoot: string): string[] {
  const pluginsRoot = join(workspaceRoot, 'apps', 'plugins');
  if (!existsSync(pluginsRoot)) return [];
  return readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => {
      const projectFile = join(pluginsRoot, name, 'project.json');
      if (!existsSync(projectFile)) return false;
      try {
        const project = JSON.parse(readFileSync(projectFile, 'utf8')) as { targets?: Record<string, unknown> };
        return Boolean(project.targets?.['install-dev']);
      } catch {
        // A project.json being edited must not stop every launch; the plugin is just not offered.
        return false;
      }
    })
    .sort();
}

/** The plugins to install: the requested ones plus those that a sidecar or the WAGO runtime needs. */
export function pluginsToInstall(features: Features): string[] {
  const plugins = new Set(features.plugins);
  if (features.matter) plugins.add(MATTER_PLUGIN);
  if (features.slicer) plugins.add(SLICER_PLUGIN);
  if (features.wagoRuntime) plugins.add(WAGO_PLUGIN);
  return [...plugins].sort();
}

/** The nx target that prepares the requested API assets, if any. */
export function assetTarget(features: Features): string | undefined {
  if (features.kiosk && features.attractap) return 'prepare-all-assets';
  if (features.kiosk) return 'prepare-kiosk-assets';
  if (features.attractap) return 'prepare-attractap-assets';
  return undefined;
}

/** nx argument lists to run, in order, before the dev servers start. */
export function preparationSteps(features: Features): string[][] {
  const steps: string[][] = [];
  const assets = assetTarget(features);
  if (assets) steps.push(['run-many', '-t', assets, '--projects=api']);
  if (features.wagoRuntime) steps.push(['run-many', '-t', 'install-runtime-dev', `--projects=plugin-${WAGO_PLUGIN}`]);
  const plugins = pluginsToInstall(features);
  if (plugins.length > 0) {
    steps.push(['run-many', '-t', 'install-dev', `--projects=${plugins.map((name) => `plugin-${name}`).join(',')}`]);
  }
  return steps;
}

/** The value of `name` in a dotenv file's text, or undefined when it is missing or empty. */
export function readDotenvValue(text: string, name: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match || match[1] !== name) continue;
    const value = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    return value === '' ? undefined : value;
  }
  return undefined;
}

interface ServiceToken {
  env: string;
  fileEnv: string;
  /** The comment written above a new token in `.env`. */
  comment: string;
}

/**
 * A sidecar's service token: from the environment, else from `.env`, else a new one appended to `.env` so the same
 * token works across restarts (a plugin stores it once). Undefined when a token file is configured instead: the
 * sidecar then reads its token from that file.
 */
function ensureServiceToken(
  { env: tokenEnv, fileEnv, comment }: ServiceToken,
  envFile: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  if (env[fileEnv] || readDotenvValue(text, fileEnv)) return undefined;
  const fromEnv = env[tokenEnv];
  if (fromEnv) return fromEnv;
  const stored = readDotenvValue(text, tokenEnv);
  if (stored) return stored;
  const token = randomBytes(48).toString('base64');
  const separator = text === '' || text.endsWith('\n') ? '' : '\n';
  appendFileSync(envFile, `${separator}\n# ${comment}\n${tokenEnv}=${token}\n`);
  return token;
}

export const ensureMatterToken = (envFile: string, env: NodeJS.ProcessEnv = process.env): string | undefined =>
  ensureServiceToken(
    {
      env: MATTER_TOKEN_ENV,
      fileEnv: MATTER_TOKEN_FILE_ENV,
      comment: 'Matter sidecar service token for `pnpm serve --with-matter` (development only).',
    },
    envFile,
    env,
  );

export const ensureSlicerToken = (envFile: string, env: NodeJS.ProcessEnv = process.env): string | undefined =>
  ensureServiceToken(
    {
      env: SLICER_TOKEN_ENV,
      fileEnv: SLICER_TOKEN_FILE_ENV,
      comment: 'Slicer sidecar service token for `pnpm serve --with-slicer` (development only).',
    },
    envFile,
    env,
  );

export const LICENSE_SERVER_ENABLED_ENV = 'LICENSE_SERVER_ENABLED';

/**
 * Whether the launcher must turn the license server off for the API. A development API never contacts the production
 * license server unless asked to: `.env.example` writes `LICENSE_SERVER_ENABLED=false`, but `.env` files created
 * before that line existed lack it, and the API's default is on. A value set in the environment or in `.env` (not
 * blank, which the API treats as unset) wins.
 */
export function licenseServerOffByDefault(envFile: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env[LICENSE_SERVER_ENABLED_ENV]?.trim()) return false;
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  return !readDotenvValue(text, LICENSE_SERVER_ENABLED_ENV);
}

/** The choices of the last interactive launch, or undefined when there are none or they cannot be read. */
export function loadChoices(file: string, knownPlugins: string[]): Features | undefined {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<Features>;
    return {
      kiosk: saved.kiosk === true,
      attractap: saved.attractap === true,
      matter: saved.matter === true,
      slicer: saved.slicer === true,
      // Never ticked from last time: an installed runtime stays, and rebuilding it on every launch is slow.
      wagoRuntime: false,
      plugins: Array.isArray(saved.plugins) ? saved.plugins.filter((name) => knownPlugins.includes(name)) : [],
    };
  } catch {
    return undefined;
  }
}

export function saveChoices(file: string, features: Features): void {
  try {
    writeFileSync(file, `${JSON.stringify(features, null, 2)}\n`);
  } catch {
    // Remembering the choices is a convenience; the launch goes on without it.
  }
}
