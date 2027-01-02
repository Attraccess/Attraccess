import { sameText } from '../contract';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  offlineSnapshot,
  type DriverConfig,
  type PrinterConnection,
  type PrinterJob,
  type PrinterSnapshot,
} from '../contract';
import { runDriverContract, testContext, until } from '../testing/driver-suite.test-cases';
import { digestAuthorization, parseChallenge, type DigestChallenge } from './digest';
import { prusalinkDriver } from './driver';
import { FakePrusaLink, PNG, SERIAL, type FakeOptions } from './fake-prusalink.test-utils';
import { toSnapshot } from './status';

runDriverContract(prusalinkDriver, { driverId: 'prusalink', start: () => new FakePrusaLink().start() });

const challengeOf = (header: string): DigestChallenge => {
  const challenge = parseChallenge(header);
  if (!challenge) throw new Error('no challenge');
  return challenge;
};

describe('PrusaLink digest', () => {
  // The example of RFC 7616 / RFC 2617.
  const rfc =
    'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", ' +
    'opaque="5ccc069c403ebaf9f0171e9517f40e41"';
  const request = { username: 'Mufasa', password: 'Circle Of Life', method: 'GET', uri: '/dir/index.html', count: 1 };

  it('answers the example of the RFC', () => {
    const header = digestAuthorization(challengeOf(rfc), { ...request, cnonce: '0a4f113b' });
    expect(header).toContain('response="6629fae49393a05397450978507c4ef1"');
    expect(header).toContain('nc=00000001');
    expect(header).toContain('opaque="5ccc069c403ebaf9f0171e9517f40e41"');
  });

  it('tolerates a challenge without qop and opaque and with odd quoting', () => {
    const challenge = challengeOf(`Digest realm=Printer API, nonce='abc123, stale="false`);
    expect(challenge).toMatchObject({ nonce: 'abc123', qop: null, opaque: null });
    const header = digestAuthorization(challenge, request);
    expect(header).not.toContain('qop');
    expect(header).not.toContain('cnonce');
    expect(header).not.toContain('opaque');
  });

  it('ignores other schemes', () => {
    expect(parseChallenge('Basic realm="x"')).toBeNull();
    expect(parseChallenge(null)).toBeNull();
    expect(parseChallenge('Basic realm="x", Digest realm="y", nonce="z"')).toMatchObject({ realm: 'y', nonce: 'z' });
  });
});

describe('PrusaLink driver', () => {
  let fake: FakePrusaLink;
  let connection: PrinterConnection | null = null;

  const connect = async (options: FakeOptions = {}, config?: DriverConfig) => {
    fake = await new FakePrusaLink(options).start();
    const open = prusalinkDriver.connect(config ?? fake.config, testContext(), () => undefined);
    connection = open;
    await until(() => open.snapshot().online, 'online');
    return open;
  };

  afterEach(async () => {
    await connection?.close();
    connection = null;
    await fake?.stop();
  });

  it('works with the non-standard digest header', async () => {
    const open = await connect({ digest: 'legacy' });
    await expect(open.listFiles()).resolves.toEqual([]);
  });

  it('works with an API key instead of a password', async () => {
    await connect({ apiKey: 'k3y' });
    expect(fake.requests.every((request) => !request.headers.authorization)).toBe(true);
    await expect(prusalinkDriver.test(fake.config, testContext())).resolves.toMatchObject({
      result: 'ok',
      serial: SERIAL,
      name: 'MuadDib',
    });
  });

  it('takes a new nonce when the old one is stale, also for an upload', async () => {
    const open = await connect();
    const directory = await mkdtemp(join(tmpdir(), 'prusalink-'));
    try {
      const local = join(directory, 'file');
      await writeFile(local, 'G28\n'.repeat(1000));
      fake.expireNonce();
      await expect(open.listFiles()).resolves.toEqual([]);
      fake.expireNonce();
      await expect(open.uploadFile(local, 'a b#%.gcode')).resolves.toBe('usb/a b#%.gcode');
      expect(fake.content('a b#%.gcode')?.toString()).toBe('G28\n'.repeat(1000));
      const put = fake.requests.find((request) => request.method === 'PUT' && request.status === 201);
      expect(put?.headers).toMatchObject({
        overwrite: '?1',
        'print-after-upload': '?0',
        'content-length': '4000',
        'content-type': 'application/octet-stream',
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('maps the printer states', async () => {
    const open = await connect();
    const reaches = (state: string) => until(() => open.snapshot().state === state, state);
    fake.print({ fileName: 'a.bgcode' });
    await reaches('printing');
    fake.raw = 'BUSY';
    await reaches('preparing');
    fake.raw = 'ATTENTION';
    await reaches('paused');
    expect(open.snapshot().faults).toEqual([expect.objectContaining({ severity: 'warning' })]);
    fake.fail();
    await reaches('error');
    expect(open.snapshot().faults).toEqual([
      expect.objectContaining({ severity: 'serious', text: sameText('Heating failed') }),
    ]);
    fake.message = null;
    fake.raw = 'STOPPED';
    await reaches('cancelled');
    fake.raw = 'IDLE';
    await until(() => open.snapshot().diagnostics['prusalink.state'] === 'IDLE', 'idle');
    expect(open.snapshot()).toMatchObject({ state: 'cancelled', job: { fileName: 'a.bgcode' }, faults: [] });
    fake.raw = 'READY';
    fake.print({ fileName: 'b.gcode' });
    await reaches('printing');
    expect(open.snapshot()).toMatchObject({ progress: 0, job: { fileName: 'b.gcode' }, measuredGrams: null });
  });

  it('keeps a finished job when the printer is idle again between two polls', async () => {
    const open = await connect();
    fake.print({ fileName: 'a.gcode' });
    fake.progress(99);
    await until(() => open.snapshot().progress === 99, '99 %');
    fake.raw = 'IDLE';
    fake.job = null;
    await until(() => open.snapshot().state === 'finished', 'finished');
    expect(open.snapshot().job?.fileName).toBe('a.gcode');
  });

  it('does not call a print cancelled when attention without a job ends', async () => {
    const open = await connect();
    fake.raw = 'ATTENTION';
    await until(() => open.snapshot().state === 'paused', 'paused');
    fake.raw = 'IDLE';
    await until(() => open.snapshot().state === 'idle', 'idle');
  });

  it('reads the file metadata', async () => {
    const open = await connect();
    fake.print({ fileName: 'a.gcode', grams: 12.5, durationSeconds: 90 });
    await until(() => open.snapshot().job !== null, 'the job');
    const job = open.snapshot().job as PrinterJob;
    const expected = { grams: 12.5, durationSeconds: 90, materialType: null, printerModel: null };
    await expect(open.jobMetadata(job)).resolves.toEqual(expected);
    await expect(open.jobMetadata({ ...job, id: null })).resolves.toEqual(expected);
    await expect(open.jobMetadata({ id: null, fileName: 'x', filePath: 'usb/x.gcode' })).resolves.toBeNull();
  });

  it('has a camera only when the printer has one', async () => {
    const without = await connect();
    expect(without.snapshot().capabilities.has('camera')).toBe(false);
    await expect(without.cameraSnapshot()).resolves.toBeNull();
    await without.close();
    await fake.stop();
    const open = await connect({ camera: true });
    expect(open.snapshot().capabilities.has('camera')).toBe(true);
    await expect(open.cameraSnapshot()).resolves.toEqual({ contentType: 'image/png', data: PNG });
  });

  it('refuses paths that leave the storage and a command without a job', async () => {
    const open = await connect();
    await expect(open.deleteFile('usb/../x')).rejects.toMatchObject({ code: 'invalid' });
    await expect(open.execute({ type: 'start', path: '../x' })).resolves.toMatchObject({ outcome: 'rejected' });
    await expect(open.execute({ type: 'pause' })).resolves.toEqual({ outcome: 'refused', reason: 'no_job' });
  });

  it('never follows a redirect', async () => {
    let visited = 0;
    const other = createServer((_request, response) => {
      visited += 1;
      response.end('{}');
    });
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    try {
      fake = await new FakePrusaLink().start();
      fake.redirectTo = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
      await expect(prusalinkDriver.test(fake.config, testContext())).resolves.toMatchObject({
        result: 'wrong_device',
      });
      expect(visited).toBe(0);
    } finally {
      other.close();
    }
  });

  it('does not claim to know how a job ended that it lost sight of', () => {
    const printing: PrinterSnapshot = {
      ...offlineSnapshot(),
      online: true,
      state: 'printing',
      progress: 50,
      job: { id: '1', fileName: 'a.gcode', filePath: null },
    };
    const next = (online: boolean, cancelRequested = false) =>
      toSnapshot(
        { ...printing, online },
        { status: { printer: { state: 'IDLE' } }, job: null, info: null, capabilities: new Set(), cancelRequested },
      ).state;
    expect(next(true)).toBe('cancelled');
    expect(next(false)).toBe('idle');
    expect(next(false, true)).toBe('cancelled');
  });
});
