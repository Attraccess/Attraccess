// The slicer sidecar of `pnpm serve --with-slicer`. It needs OrcaSlicer: from the sidecar's container image, or, with
// SLICER_ORCA_PATH and SLICER_PROFILES_DIR naming an extracted OrcaSlicer, from source next to the API.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readDotenvValue, SLICER_TOKEN_ENV, SLICER_TOKEN_FILE_ENV } from '../lib/dev-serve-features.mts';

export const SLICER_HOST = '127.0.0.1';
const IMAGE = 'attraccess/slicer-sidecar:local';

export interface DevSlicer {
  url: string;
  /** The nx project to serve; undefined when the sidecar runs in a container. */
  project?: string;
  stop(): void;
}

const docker = (args: string[], env: NodeJS.ProcessEnv, stdio: 'inherit' | 'ignore') =>
  spawnSync('docker', args, { env, stdio }).status === 0;

/**
 * The environment for `docker run`: with a token file, the container gets the token read from it, because the file is
 * not in the container. Only Docker gets it, since the API refuses a token next to a token file.
 */
function containerEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const dotenv = join(process.cwd(), '.env');
  const file =
    env[SLICER_TOKEN_FILE_ENV] ||
    (existsSync(dotenv) ? readDotenvValue(readFileSync(dotenv, 'utf8'), SLICER_TOKEN_FILE_ENV) : undefined);
  if (!file) return env;
  try {
    return { ...env, [SLICER_TOKEN_ENV]: readFileSync(file, 'utf8').trim() };
  } catch {
    throw new Error(`${SLICER_TOKEN_FILE_ENV} names ${file}, which cannot be read.`);
  }
}

export function startDevSlicer(port: number, env: NodeJS.ProcessEnv): DevSlicer {
  if (env.SLICER_ORCA_PATH) {
    if (!env.SLICER_PROFILES_DIR)
      throw new Error('SLICER_ORCA_PATH needs SLICER_PROFILES_DIR: the folder with the JSON profiles of that version.');
    env.SLICER_SIDECAR_BIND_HOST = SLICER_HOST;
    env.SLICER_SIDECAR_PORT = String(port);
    return { url: `http://${SLICER_HOST}:${port}`, project: 'slicer-sidecar', stop: () => undefined };
  }
  const image = env.SLICER_SIDECAR_IMAGE || IMAGE;
  if (!docker(['image', 'inspect', image], env, 'ignore')) {
    console.log(`Slicer: ${image} is not there yet, building it (about 1.5 GB, this takes a while).`);
    if (image !== IMAGE || !docker(['build', '-f', 'apps/slicer-sidecar/Dockerfile', '-t', IMAGE, '.'], env, 'inherit'))
      throw new Error('The slicer needs Docker and its image, or SLICER_ORCA_PATH and SLICER_PROFILES_DIR.');
  }
  const name = `attraccess-slicer-dev-${port}`;
  const started = spawnSync(
    'docker',
    [
      'run',
      '--detach',
      '--rm',
      '--name',
      name,
      // Published on loopback only; inside the container the sidecar speaks HTTPS with the certificate of its token.
      '--publish',
      `${SLICER_HOST}:${port}:8582`,
      '--read-only',
      '--tmpfs',
      '/tmp:exec,size=2g',
      '--memory',
      '4g',
      // As in the shipped Compose files.
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
      '--pids-limit',
      '512',
      '--env',
      SLICER_TOKEN_ENV,
      '--env',
      `SLICER_SIDECAR_ALLOWED_HOSTS=${SLICER_HOST},localhost`,
      image,
    ],
    { env: containerEnv(env), stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' },
  );
  if (started.status !== 0)
    throw new Error(`The slicer container did not start: ${(started.stderr || String(started.error ?? '')).trim()}`);
  return {
    url: `https://${SLICER_HOST}:${port}`,
    stop: () => {
      docker(['rm', '--force', name], env, 'ignore');
    },
  };
}
