import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { spawnSync } = vi.hoisted(() => ({ spawnSync: vi.fn() }));
vi.mock('node:child_process', () => ({ spawnSync }));
import { startDevSlicer } from './dev-slicer.mts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'attraccess-dev-slicer-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  spawnSync.mockReset().mockReturnValue({ status: 0, stderr: '' });
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** The `docker <command>` calls: their arguments and the environment Docker got. */
const calls = (command: string) =>
  spawnSync.mock.calls
    .filter(([program, args]) => program === 'docker' && args[0] === command)
    .map(([, args, options]) => ({ args: args as string[], env: options.env as NodeJS.ProcessEnv }));

describe('startDevSlicer', () => {
  it('runs the image on loopback, passes the token by name only, and removes the container at the end', () => {
    const slicer = startDevSlicer(8590, { SLICER_SIDECAR_AUTH_TOKEN: 'inline-token' });
    expect(slicer).toMatchObject({ url: 'https://127.0.0.1:8590' });
    expect(slicer.project).toBeUndefined();
    const [{ args, env }] = calls('run');
    expect(args).toContain('127.0.0.1:8590:8582');
    expect(args.at(-1)).toBe('attraccess/slicer-sidecar:local');
    expect(args.join(' ')).not.toContain('inline-token');
    expect(env.SLICER_SIDECAR_AUTH_TOKEN).toBe('inline-token');
    expect(calls('build')).toEqual([]);
    slicer.stop();
    expect(calls('rm')[0].args).toEqual(['rm', '--force', 'attraccess-slicer-dev-8590']);
  });

  it('gives the container the token of a token file, and nobody else', () => {
    const file = join(dir, 'token');
    writeFileSync(file, 'token-from-file\n');
    const env = { SLICER_SIDECAR_AUTH_TOKEN_FILE: file };
    startDevSlicer(8590, env);
    expect(calls('run')[0].env.SLICER_SIDECAR_AUTH_TOKEN).toBe('token-from-file');
    expect(env).toEqual({ SLICER_SIDECAR_AUTH_TOKEN_FILE: file });
    writeFileSync(join(dir, '.env'), `SLICER_SIDECAR_AUTH_TOKEN_FILE=${file}\n`);
    startDevSlicer(8590, {});
    expect(calls('run')[1].env.SLICER_SIDECAR_AUTH_TOKEN).toBe('token-from-file');
    expect(() => startDevSlicer(8590, { SLICER_SIDECAR_AUTH_TOKEN_FILE: join(dir, 'gone') })).toThrow('cannot be read');
  });

  it("shows Docker's reason when the container does not start", () => {
    spawnSync.mockImplementation((_, [command]) =>
      command === 'run' ? { status: 125, stderr: 'port is already allocated\n' } : { status: 0 },
    );
    expect(() => startDevSlicer(8590, {})).toThrow('did not start: port is already allocated');
    spawnSync.mockImplementation((_, [command]) =>
      command === 'run' ? { status: null, stderr: null, error: new Error('spawn docker ENOENT') } : { status: 0 },
    );
    expect(() => startDevSlicer(8590, {})).toThrow('spawn docker ENOENT');
  });

  it('builds the image when it is missing, but not an image of another name', () => {
    spawnSync.mockImplementation((_, [command]) => ({ status: command === 'image' ? 1 : 0, stderr: '' }));
    startDevSlicer(8590, {});
    expect(calls('build')).toHaveLength(1);
    expect(() => startDevSlicer(8590, { SLICER_SIDECAR_IMAGE: 'mine:1' })).toThrow('needs Docker and its image');
    expect(calls('build')).toHaveLength(1);
  });

  it('runs from source with an extracted OrcaSlicer', () => {
    const env: NodeJS.ProcessEnv = { SLICER_ORCA_PATH: '/orca/AppRun' };
    expect(() => startDevSlicer(8590, env)).toThrow('SLICER_PROFILES_DIR');
    env.SLICER_PROFILES_DIR = '/orca/profiles';
    expect(startDevSlicer(8590, env)).toMatchObject({ url: 'http://127.0.0.1:8590', project: 'slicer-sidecar' });
    expect(env).toMatchObject({ SLICER_SIDECAR_BIND_HOST: '127.0.0.1', SLICER_SIDECAR_PORT: '8590' });
    expect(spawnSync).not.toHaveBeenCalled();
  });
});
