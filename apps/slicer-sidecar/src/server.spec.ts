import { encodeSliceRequest, SLICER_PATHS, WARNINGS_HEADER, type SliceHeader } from '@attraccess/slicer-contract';
import { existsSync, readFileSync } from 'node:fs';
import { request as raw } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SidecarConfig } from './config';
import { createSidecar, type Sidecar } from './server';
import { cubePlate } from './testing/cube';
import { writeFakeOrca, writeProfiles } from './testing/fixtures';

const TOKEN = 'x'.repeat(40);

describe('slicer sidecar', () => {
  let root: string;
  let temp: string;
  let sidecar: Sidecar | null = null;
  let base = '';

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'slicer-spec-'));
    await writeProfiles(join(root, 'profiles'));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));
  afterEach(async () => {
    await sidecar?.stop();
    sidecar = null;
  });

  async function start(behaviour: 'ok' | 'off_bed' | 'hang' = 'ok', config: Partial<SidecarConfig> = {}) {
    temp = await mkdtemp(join(root, 'temp-'));
    sidecar = createSidecar({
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
    });
    base = `http://127.0.0.1:${await sidecar.start()}`;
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
    expect(await (await get(SLICER_PATHS.version)).json()).toMatchObject({ orcaslicer: '2.5.4', contract: '1.0' });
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
        { name: 'Generic PETG @System', type: 'PETG' },
        { name: 'PLA @Mini', type: 'PLA' },
      ],
    });
    expect((await get(`${SLICER_PATHS.options}?vendor=..&machine=x`)).status).toBe(422);
  });

  it('gives the slicer complete profiles, without scripts and without the sidecar environment', async () => {
    await start();
    process.env['SLICER_SIDECAR_AUTH_TOKEN'] = TOKEN;
    const response = await post(request());
    delete process.env['SLICER_SIDECAR_AUTH_TOKEN'];
    expect(response.status).toBe(200);
    expect(JSON.parse(decodeURIComponent(response.headers.get(WARNINGS_HEADER) as string))).toEqual(['nozzle_hot']);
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
    expect(run.args).toContain('--arrange');
    await until(async () => (await readdir(temp)).length === 0);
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
    await until(async () => (await readdir(temp)).length === 0);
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
