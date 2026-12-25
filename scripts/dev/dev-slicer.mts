// The slicer sidecar of `pnpm serve --with-slicer`. It needs OrcaSlicer: from the sidecar's container image, or, with
// SLICER_ORCA_PATH and SLICER_PROFILES_DIR naming an extracted OrcaSlicer, from source next to the API.

import { spawnSync } from 'node:child_process';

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
  const started = docker(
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
      '--env',
      'SLICER_SIDECAR_AUTH_TOKEN',
      '--env',
      `SLICER_SIDECAR_ALLOWED_HOSTS=${SLICER_HOST},localhost`,
      image,
    ],
    env,
    'ignore',
  );
  if (!started) throw new Error(`The slicer container did not start. See \`docker logs ${name}\`.`);
  return {
    url: `https://${SLICER_HOST}:${port}`,
    stop: () => {
      docker(['rm', '--force', name], env, 'ignore');
    },
  };
}
