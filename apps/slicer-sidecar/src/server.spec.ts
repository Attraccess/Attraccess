import {
  encodeSliceRequest,
  OPTION_KEYS_PARAM,
  SLICER_PATHS,
  slicerCaCertificate,
  WARNINGS_HEADER,
  type MachineOptions,
  type SliceHeader,
} from '@attraccess/slicer-contract';
import { existsSync, readFileSync } from 'node:fs';
import { request as raw } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SidecarConfig } from './config';
import { createSidecar, type Sidecar } from './server';
import { cubePlate } from './testing/cube';
import { FLOATING, type OrcaBehaviour, writeFakeOrca, writeProfiles } from './testing/fixtures';

const TOKEN = 'x'.repeat(40);

describe('slicer sidecar', () => {
  let root: string;
  let temp: string;
  let sidecar: Sidecar | null = null;
  let base = '';
  let logged: string[] = [];

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'slicer-spec-'));
    await writeProfiles(join(root, 'profiles'));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));
  afterEach(async () => {
    await sidecar?.stop();
    sidecar = null;
  });

  async function start(behaviour: OrcaBehaviour = 'ok', config: Partial<SidecarConfig> = {}, maxBodyBytes?: number) {
    logged = [];
    temp = await mkdtemp(join(root, 'temp-'));
    const complete: SidecarConfig = {
      token: TOKEN,
      host: '127.0.0.1',
      port: 0,
      allowedHosts: [],
      tls: false,
      orcaPath: await writeFakeOrca(root, behaviour),
      profilesDir: join(root, 'profiles'),
      orcaVersion: '2.5.4',
      tempDir: temp,
      maxConcurrent: 2,
      ...config,
    };
    sidecar = createSidecar(complete, (message) => logged.push(message), maxBodyBytes);
    base = `http${complete.tls ? 's' : ''}://127.0.0.1:${await sidecar.start()}`;
  }

  const bodyOf = async (response: Response) =>
    (await response.json()) as { code?: string; message?: string; returnCode?: number };
  const get = (path: string, token: string | null = TOKEN) =>
    fetch(`${base}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

  const header: SliceHeader = {
    machine: { vendor: 'BBL', name: 'Mini 0.4 nozzle' },
    process: { vendor: 'BBL', name: 'Standard @Mini', overrides: { wall_loops: '4' } },
    filaments: [{ vendor: 'BBL', name: 'PLA @Mini' }],
    output: '3mf',
    limits: { timeoutSeconds: 30, maxUnpackedBytes: 1024 * 1024, maxTriangles: 1000 },
  };
  const post = (body: Buffer, signal?: AbortSignal) =>
    fetch(`${base}${SLICER_PATHS.slice}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: new Uint8Array(body),
      signal,
    });
  const request = (patch: Partial<SliceHeader> = {}, plate = cubePlate()) =>
    encodeSliceRequest({ ...header, ...patch }, plate);

  it('answers the liveness check without a token and nothing else', async () => {
    await start();
    expect((await get(SLICER_PATHS.live, null)).status).toBe(200);
    for (const token of [null, 'y'.repeat(40)]) {
      const response = await get(SLICER_PATHS.version, token);
      expect(response.status).toBe(401);
      expect((await bodyOf(response)).code).toBe('unauthorized');
    }
    expect((await post(request())).status).toBe(200);
    expect(await (await get(SLICER_PATHS.version)).json()).toMatchObject({ orcaslicer: '2.5.4', contract: '1.1' });
  });

  it('offers single-nozzle printers with their processes and filaments', async () => {
    await start();
    expect(await (await get(SLICER_PATHS.profiles)).json()).toEqual([
      {
        vendor: 'BBL',
        name: 'Mini 0.4 nozzle',
        model: 'Mini',
        nozzle: 0.4,
        defaultProcess: 'Standard @Mini',
        defaultFilaments: ['PLA @Mini'],
      },
    ]);
    const options = await (await get(`${SLICER_PATHS.options}?vendor=BBL&machine=Mini%200.4%20nozzle`)).json();
    expect(options).toEqual({
      processes: [{ name: 'Standard @Mini', layerHeight: 0.2 }],
      filaments: [
        { name: 'Generic PETG @Mini', type: 'PETG', filamentId: 'GFG99' },
        { name: 'PLA @Mini', type: 'PLA', filamentId: null },
      ],
    });
    const keys = `${OPTION_KEYS_PARAM}=wall_loops,filament_type,no_such_key`;
    const valued = (await (
      await get(`${SLICER_PATHS.options}?vendor=BBL&machine=Mini%200.4%20nozzle&${keys}`)
    ).json()) as MachineOptions;
    expect(valued.processes[0].values).toEqual({ wall_loops: '2' });
    expect(valued.filaments[1].values).toEqual({ filament_type: ['PLA'] });
    expect((await get(`${SLICER_PATHS.options}?vendor=..&machine=x`)).status).toBe(422);
  });

  it('gives the slicer complete profiles, without scripts and without the sidecar environment', async () => {
    await start();
    process.env['SLICER_SIDECAR_AUTH_TOKEN'] = TOKEN;
    const response = await post(request());
    delete process.env['SLICER_SIDECAR_AUTH_TOKEN'];
    expect(response.status).toBe(200);
    expect(JSON.parse(decodeURIComponent(response.headers.get(WARNINGS_HEADER) as string))).toEqual([
      FLOATING,
      'Something is odd in /plate.3mf.',
      'nozzle_hot',
    ]);
    // What the slicer replaced in a profile is for the log only.
    expect(logged).toEqual(['OrcaSlicer cannot read "x" for wall_loops and used "2".']);
    expect(
      Buffer.from(await response.arrayBuffer())
        .subarray(0, 2)
        .toString(),
    ).toBe('PK');
    const run = JSON.parse(await readFile(join(root, 'last-run.json'), 'utf8'));
    expect(run.process).toMatchObject({ layer_height: '0.2', wall_loops: '4' });
    expect(run.process.post_process).toBeUndefined();
    // The included template wins over what the machine inherits.
    expect(run.machine).toMatchObject({ machine_start_gcode: 'mini start', printable_height: '180' });
    expect(run.env['SLICER_SIDECAR_AUTH_TOKEN']).toBeUndefined();
    await until(async () => (await readdir(temp)).length === 0);
  });

  it('loads the filaments in order and leaves the plate as it is arranged', async () => {
    await start();
    const filaments = [{ vendor: 'BBL', name: 'PLA @Mini' }, { name: 'Generic PETG @System' }];
    expect((await post(request({ filaments }))).status).toBe(200);
    const run = JSON.parse(await readFile(join(root, 'last-run.json'), 'utf8'));
    expect(run.args).toEqual([
      '--load-settings',
      'machine.json;process.json',
      '--load-filaments',
      'filament0.json;filament1.json',
      '--arrange',
      '0',
      '--slice',
      '0',
      '--outputdir',
      'out',
      '--export-3mf',
      'out.gcode.3mf',
      expect.stringMatching(/plate\.3mf$/),
    ]);
    expect(run.filaments).toEqual(['PLA @Mini', 'Generic PETG @System']);
  });

  it('slices over HTTPS with the certificate derived from the token', async () => {
    await start('ok', { tls: true, allowedHosts: ['slicer-sidecar'] });
    const { port } = new URL(base);
    const send = (ca: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        const outgoing = httpsRequest(
          {
            host: '127.0.0.1',
            port,
            method: 'POST',
            path: SLICER_PATHS.slice,
            ca,
            servername: 'slicer-sidecar',
            headers: { host: `slicer-sidecar:${port}`, authorization: `Bearer ${TOKEN}` },
          },
          (response) => {
            response.resume();
            resolve(response.statusCode);
          },
        );
        outgoing.on('error', reject);
        outgoing.end(request());
      });
    expect(await send(slicerCaCertificate(TOKEN))).toBe(200);
    await expect(send(slicerCaCertificate('y'.repeat(40)))).rejects.toThrow(/certificate/);
  });

  it('hands out complete profiles of the kinds asked for', async () => {
    await start();
    const resolve = (body: string) =>
      fetch(`${base}${SLICER_PATHS.resolve}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}` },
        body,
      });
    const response = await resolve(JSON.stringify({ process: header.process, filament: header.filaments[0] }));
    const resolved = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(resolved)).toEqual(['process', 'filament']);
    expect(resolved).toMatchObject({
      process: { layer_height: '0.2', wall_loops: '4' },
      filament: { filament_type: ['PLA'] },
    });
    expect((await bodyOf(await resolve(JSON.stringify({ machine: { name: 'nothing' } })))).code).toBe(
      'unknown_profile',
    );
    expect((await bodyOf(await resolve('{'))).code).toBe('bad_request');
    const large = await resolve(JSON.stringify({ unused: 'x'.repeat(5 * 1024 * 1024) }));
    expect(large.status).toBe(413);
    expect((await bodyOf(large)).code).toBe('too_large');
  });

  it('refuses a slice request over the size limit and keeps nothing of it', async () => {
    await start('ok', {}, 100_000);
    const response = await post(request({}, Buffer.alloc(3_000_000)));
    expect(response.status).toBe(413);
    expect((await bodyOf(response)).code).toBe('too_large');
    await until(async () => (await readdir(temp)).length === 0);
    expect((await post(request())).status).toBe(200);
  });

  it('hands out the G-code for printers that take no 3MF, also for an imported profile', async () => {
    await start();
    const response = await post(
      request({ output: 'gcode', process: { content: { inherits: 'Standard @Mini', wall_loops: '3' } } }),
    );
    expect(await response.text()).toContain('G1 X1 Y1 E1');
  });

  it('names an own printer profile after the built-in one it inherits from, which the processes list', async () => {
    await start();
    const content = { name: 'My Mini', inherits: 'Mini 0.4 nozzle', from: 'User' };
    expect((await post(request({ machine: { content } }))).status).toBe(200);
    const run = JSON.parse(await readFile(join(root, 'last-run.json'), 'utf8'));
    expect(run.machine).toMatchObject({ name: 'Mini 0.4 nozzle', printable_height: '180' });
  });

  it('passes on why the slicer refused, without its paths', async () => {
    await start('off_bed');
    const response = await post(request());
    expect(response.status).toBe(422);
    const body = await bodyOf(response);
    expect(body).toMatchObject({ code: 'slicer_failed', returnCode: -52 });
    expect(body.message).not.toContain(temp);
    expect(logged).toEqual(['A slice failed: slicer_failed, return code -52, Over the edge of .']);
    await until(async () => (await readdir(temp)).length === 0);
  });

  it('keeps the names of objects out of the log', async () => {
    await start('named');
    expect(await bodyOf(await post(request()))).toMatchObject({ message: 'Cube 1: no layers.', returnCode: -100 });
    expect(logged).toEqual(['A slice failed: slicer_failed, return code -100, OrcaSlicer could not slice the model.']);
  });

  it('says so when the slicer ran out of memory, and when it crashed', async () => {
    await start('out_of_memory');
    expect(await bodyOf(await post(request()))).toEqual({
      code: 'slicer_failed',
      message: 'The slicer ran out of memory and was stopped.',
      returnCode: -14,
    });
    expect(logged).toEqual([
      'A slice failed: slicer_failed, return code -14, The slicer ran out of memory and was stopped.',
    ]);
    await sidecar?.stop();
    await start('crash');
    expect(await bodyOf(await post(request()))).toEqual({
      code: 'slicer_failed',
      message: 'The slicer stopped unexpectedly (SIGSEGV).',
    });
  });

  it('refuses unknown profiles and plates over the limits', async () => {
    await start();
    const code = async (body: Buffer) => (await bodyOf(await post(body))).code;
    expect(await code(request({ process: { name: 'nothing' } }))).toBe('unknown_profile');
    expect(await code(request({}, Buffer.from('not a zip')))).toBe('bad_request');
    expect(await code(request({ limits: { ...header.limits, maxTriangles: 5 } }))).toBe('too_complex');
    expect(await code(request({ limits: { ...header.limits, maxUnpackedBytes: 100 } }))).toBe('too_large');
    expect(await code(request({ filaments: [] }))).toBe('bad_request');
    expect(await code(request({ filaments: [null] as never }))).toBe('bad_request');
    expect(await code(Buffer.from('xx'))).toBe('bad_request');
  });

  /** Running, and not only waiting to be collected. */
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return !/State:\s+Z/.test(readFileSync(`/proc/${pid}/status`, 'utf8'));
    } catch {
      return false;
    }
  };
  const until = async (check: () => boolean | Promise<boolean>) => {
    for (let tries = 0; tries < 200 && !(await check()); tries++) await new Promise((r) => setTimeout(r, 50));
    expect(await check()).toBe(true);
  };

  it('stops a slice over the time limit and leaves no process or files', async () => {
    await start('hang');
    await rm(join(root, 'hang.pid'), { force: true });
    const response = await post(request({ limits: { ...header.limits, timeoutSeconds: 3 } }));
    expect((await bodyOf(response)).code).toBe('timeout');
    expect(logged).toEqual(['A slice failed: timeout, Slicing took too long and was stopped.']);
    const pid = Number(await readFile(join(root, 'hang.pid'), 'utf8'));
    await until(() => !alive(pid));
    await until(async () => (await readdir(temp)).length === 0);
  });

  it('cancels when the request is closed, and takes no more than it may at once', async () => {
    await start('hang', { maxConcurrent: 1 });
    await rm(join(root, 'hang.pid'), { force: true });
    const controller = new AbortController();
    const first = post(request(), controller.signal).catch(() => null);
    await until(() => existsSync(join(root, 'hang.pid')));
    expect((await bodyOf(await post(request()))).code).toBe('busy');
    const pid = Number(await readFile(join(root, 'hang.pid'), 'utf8'));
    controller.abort();
    await first;
    // Cancelling is no failure.
    expect(logged).toEqual([]);
    await until(() => !alive(pid));
    await until(async () => (await readdir(temp)).length === 0);
  });

  it('removes what an earlier process left in its temporary folder', async () => {
    const left = await mkdtemp(join(root, 'left-'));
    await mkdir(join(left, 'slicer-job-old'));
    await writeFile(join(left, 'keep'), 'x');
    await start('ok', { tempDir: left });
    expect(await readdir(left)).toEqual(['keep']);
  });

  it('refuses a foreign host name', async () => {
    await start();
    const status = await new Promise((resolve) => {
      raw(`${base}${SLICER_PATHS.live}`, { headers: { host: 'evil.example' } }, (res) => resolve(res.statusCode)).end();
    });
    expect(status).toBe(403);
  });
});
