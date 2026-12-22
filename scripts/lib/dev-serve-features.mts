// Optional parts of a `pnpm serve` launch: API assets, the Matter sidecar and dev-installed plugins.

import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Features {
  kiosk: boolean;
  attractap: boolean;
  /** Runs the Matter sidecar next to the API and installs the Matter plugin. */
  matter: boolean;
  /** Plugin directory names under `apps/plugins` to build and install before the API starts. */
  plugins: string[];
}

export const NO_FEATURES: Features = { kiosk: false, attractap: false, matter: false, plugins: [] };

export const MATTER_PLUGIN = 'matter';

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

/** The plugins to install: the requested ones plus the Matter plugin when the sidecar runs. */
export function pluginsToInstall(features: Features): string[] {
  const plugins = new Set(features.plugins);
  if (features.matter) plugins.add(MATTER_PLUGIN);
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

/**
 * The sidecar's service token: from the environment, else from `.env`, else a new one appended to `.env` so the same
 * token works across restarts (the Matter plugin stores it once). Undefined when a token file is configured instead:
 * the sidecar then reads its token from that file.
 */
export function ensureMatterToken(envFile: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  if (env[MATTER_TOKEN_FILE_ENV] || readDotenvValue(text, MATTER_TOKEN_FILE_ENV)) return undefined;
  const fromEnv = env[MATTER_TOKEN_ENV];
  if (fromEnv) return fromEnv;
  const stored = readDotenvValue(text, MATTER_TOKEN_ENV);
  if (stored) return stored;
  const token = randomBytes(48).toString('base64');
  const separator = text === '' || text.endsWith('\n') ? '' : '\n';
  appendFileSync(
    envFile,
    `${separator}\n# Matter sidecar service token for \`pnpm serve --with-matter\` (development only).\n` +
      `${MATTER_TOKEN_ENV}=${token}\n`,
  );
  return token;
}

export const LICENSE_SERVER_URL_ENV = 'LICENSE_SERVER_URL';
/** Nothing listens on the discard port: a development API that is told to connect reaches no license server. */
export const NO_LICENSE_SERVER_URL = 'http://127.0.0.1:9';

/**
 * Whether the launcher must point the API away from the production license server. A development API never registers
 * there: `.env.example` writes an address nobody answers, but `.env` files created before that line existed lack it,
 * and the API's default is the production server. A value set in the environment or in `.env` (not blank, which the
 * API treats as unset) wins.
 */
export function licenseServerUnset(envFile: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env[LICENSE_SERVER_URL_ENV]?.trim()) return false;
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  return !readDotenvValue(text, LICENSE_SERVER_URL_ENV);
}

/** The choices of the last interactive launch, or undefined when there are none or they cannot be read. */
export function loadChoices(file: string, knownPlugins: string[]): Features | undefined {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<Features>;
    return {
      kiosk: saved.kiosk === true,
      attractap: saved.attractap === true,
      matter: saved.matter === true,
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
