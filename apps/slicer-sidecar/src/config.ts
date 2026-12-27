// The sidecar's environment. It only needs its token (and where to listen); everything else comes with each request.
import { isLoopbackHost, normaliseAllowedHost, SERVICE_TOKEN_PATTERN } from '@attraccess/sidecar-transport';
import { SLICER_DEFAULT_PORT } from '@attraccess/slicer-contract';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

export interface SidecarConfig {
  token: string;
  host: string;
  port: number;
  allowedHosts: string[];
  /** HTTPS with the certificate derived from the token; plain HTTP only for a loopback bind. */
  tls: boolean;
  /** The OrcaSlicer executable and the folder with its JSON profiles. */
  orcaPath: string;
  profilesDir: string;
  orcaVersion: string;
  tempDir: string;
  maxConcurrent: number;
}

type Env = Record<string, string | undefined>;

export const IDLE_MESSAGE =
  'No SLICER_SIDECAR_AUTH_TOKEN is set: the slicer sidecar is idle and opens no port. Set a token to use it.';

const value = (env: Env, name: string): string | undefined => env[name]?.trim() || undefined;

const hasToken = (env: Env): boolean =>
  !!value(env, 'SLICER_SIDECAR_AUTH_TOKEN') || !!value(env, 'SLICER_SIDECAR_AUTH_TOKEN_FILE');

/** A container that ships the sidecar without a token waits instead of crash-looping. */
export const idlesWithoutToken = (env: Env = process.env): boolean =>
  value(env, 'SLICER_SIDECAR_IDLE_WITHOUT_TOKEN') === 'true' && !hasToken(env);

function integer(env: Env, name: string, fallback: number, max: number): number {
  const raw = value(env, name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > max) throw new ConfigError(`${name} is not a valid number.`);
  return parsed;
}

export class ConfigError extends Error {}

function readToken(env: Env): string {
  const file = value(env, 'SLICER_SIDECAR_AUTH_TOKEN_FILE');
  const inline = value(env, 'SLICER_SIDECAR_AUTH_TOKEN');
  if (file && inline) throw new ConfigError('Set only one of SLICER_SIDECAR_AUTH_TOKEN and _FILE.');
  let token = inline;
  if (file) {
    try {
      token = readFileSync(file, 'utf8').trim();
    } catch {
      throw new ConfigError('SLICER_SIDECAR_AUTH_TOKEN_FILE cannot be read.');
    }
  }
  if (!token || !SERVICE_TOKEN_PATTERN.test(token))
    throw new ConfigError('The token must be 32-512 printable ASCII characters without spaces.');
  return token;
}

export function loadConfig(env: Env = process.env): SidecarConfig {
  const host = value(env, 'SLICER_SIDECAR_BIND_HOST') ?? '127.0.0.1';
  const allowedHosts = (env['SLICER_SIDECAR_ALLOWED_HOSTS'] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const name = normaliseAllowedHost(entry);
      if (name === null) throw new ConfigError(`SLICER_SIDECAR_ALLOWED_HOSTS: "${entry}" is not a host name.`);
      return name;
    });
  return {
    token: readToken(env),
    host,
    port: integer(env, 'SLICER_SIDECAR_PORT', SLICER_DEFAULT_PORT, 65_535),
    allowedHosts,
    tls: !isLoopbackHost(host),
    orcaPath: value(env, 'SLICER_ORCA_PATH') ?? '/opt/orca/AppRun',
    profilesDir: value(env, 'SLICER_PROFILES_DIR') ?? '/opt/profiles',
    orcaVersion: value(env, 'SLICER_ORCA_VERSION') ?? 'unknown',
    tempDir: value(env, 'SLICER_SIDECAR_TEMP_DIR') ?? tmpdir(),
    maxConcurrent: integer(env, 'SLICER_SIDECAR_MAX_CONCURRENT', 4, 64) || 1,
  };
}
