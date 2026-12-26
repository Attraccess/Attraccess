import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrinterConnection, PrinterSnapshot } from '../contract';
import { runDriverContract, testContext, until } from '../testing/driver-suite.test-cases';
import { authorize } from './authorize';
import { foundPrinters, octoprintDriver } from './driver';
import { startFakeOctoPrint, type FakeOctoPrint, type FakeOctoPrintOptions } from './fake-octoprint.test-utils';
import { OutcomeTracker, printerAway, weightOf } from './status';

runDriverContract(octoprintDriver, { driverId: 'octoprint', start: () => startFakeOctoPrint() });
// The same promises hold when only polling works.
runDriverContract(octoprintDriver, { driverId: 'octoprint', start: () => startFakeOctoPrint({ push: false }) });

describe('octoprint driver', () => {
  let fake: FakeOctoPrint;
  let connection: PrinterConnection | null = null;
  let sink: PrinterSnapshot[] = [];
  const snapshot = () => (connection as PrinterConnection).snapshot();

  const start = async (options: FakeOctoPrintOptions = {}) => {
    fake = await startFakeOctoPrint(options);
    sink = [];
    connection = octoprintDriver.connect(fake.config, testContext(), (next) => sink.push(next));
    await until(() => snapshot().online && snapshot().state !== null, 'connected');
    return connection;
  };

  afterEach(async () => {
    await connection?.close();
    connection = null;
    await fake?.stop();
  });

  it.each(['finished', 'cancelled'] as const)('infers %s when the event was missed', async (outcome) => {
    await start();
    fake.print({ fileName: 'a.gcode' });
    await until(() => snapshot().state === 'printing', 'printing');
    fake.endSilently(outcome);
    await until(() => snapshot().state === outcome, outcome);
  });

  it('tells cancelled from failed by the events', () => {
    const tracker = new OutcomeTracker();
    const ready = { state: { flags: { ready: true } }, job: null, progress: null, temperatures: null };
    tracker.apply({ ...ready, state: { flags: { printing: true } } });
    tracker.event('PrintCancelled', {});
    tracker.event('PrintFailed', { reason: 'cancelled' });
    tracker.apply({ ...ready, state: { flags: { printing: true, cancelling: true } } });
    expect(tracker.apply(ready)).toBe('cancelled');
    tracker.event('PrintFailed', { reason: 'error' });
    expect(tracker.apply(ready)).toBe('cancelled');
    tracker.event('PrintStarted', {});
    tracker.event('PrintFailed', { reason: 'error' });
    expect(tracker.apply(ready)).toBe('failed');
  });

  it('counts a printer that is switched off behind OctoPrint as offline, without an error', async () => {
    await start();
    fake.connectPrinter(false);
    await until(() => !snapshot().online, 'offline');
    expect(snapshot()).toMatchObject({ state: 'idle', faults: [] });
    expect(sink.some((item) => item.state === 'error')).toBe(false);
    fake.connectPrinter(true);
    await until(() => snapshot().online, 'back');
  });

  it('ends a print that was running when the printer lost its power', async () => {
    await start();
    fake.print({ fileName: 'a.gcode' });
    await until(() => snapshot().state === 'printing', 'printing');
    fake.connectPrinter(false);
    await until(() => !snapshot().online, 'offline');
    expect(sink.at(-2)).toMatchObject({ online: true, state: 'failed', job: { fileName: 'a.gcode' } });
  });

  it('tells a printer that is away from one with an error', () => {
    const state = (text: string, flags: Record<string, boolean>) => ({ text, flags });
    expect(printerAway(state('Offline after error: SerialException', { closedOrError: true, error: true }))).toBe(true);
    expect(printerAway(state('Error: Thermal runaway', { closedOrError: true, error: true }))).toBe(false);
    expect(printerAway(state('Operational', { closedOrError: false, error: false }))).toBe(false);
  });

  it('only reports the status with a key that may not print', async () => {
    fake = await startFakeOctoPrint({ permissions: ['STATUS'] });
    expect((await octoprintDriver.test(fake.config, testContext())).result).toBe('status_only');
    connection = octoprintDriver.connect(fake.config, testContext(), () => undefined);
    await until(() => snapshot().online, 'online');
    expect(snapshot().controllable).toBe(false);
    expect((await connection.execute({ type: 'cancel' })).outcome).toBe('refused');
  });

  it('gives the weight of a file only when OctoPrint gives one', async () => {
    await start();
    const directory = await mkdtemp(join(tmpdir(), 'octoprint-'));
    await writeFile(join(directory, 'a'), 'G28\n');
    await (connection as PrinterConnection).uploadFile(join(directory, 'a'), 'a.gcode');
    await rm(directory, { recursive: true });
    const job = { id: null, fileName: 'a.gcode', filePath: 'a.gcode' };
    expect(await (connection as PrinterConnection).jobMetadata(job)).toEqual({
      grams: null,
      durationSeconds: 600,
      materialType: null,
      printerModel: null,
    });
    fake.print({ fileName: 'a.gcode', grams: 12 });
    await until(() => snapshot().state === 'printing', 'printing');
    expect((await (connection as PrinterConnection).jobMetadata(job))?.grams).toBe(12);
    expect(snapshot().measuredGrams).toBeNull();
    expect(weightOf({ tool0: { weight: 1.5 }, tool1: { weight: 2 } })).toBe(3.5);
  });

  it('does not repeat identical reports and ignores garbage', async () => {
    await start();
    await new Promise((resolve) => setTimeout(resolve, 200));
    const count = sink.length;
    fake.raw('o');
    fake.raw('{"current":5,"unknown":{}}');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sink).toHaveLength(count);
    fake.raw('x'.repeat(5 * 1024 * 1024));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(snapshot().online).toBe(true);
  });

  it('takes a picture from the printer only, without the API key', async () => {
    await start();
    expect((await (connection as PrinterConnection).cameraSnapshot())?.contentType).toBe('image/jpeg');
    expect(fake.requests.filter((request) => request.path.startsWith('/webcam'))).toEqual([
      expect.objectContaining({ apiKey: null }),
    ]);
  });

  it('never asks another host for a picture', async () => {
    let asked = 0;
    const other = createServer((_request, response) => {
      asked += 1;
      response.end();
    });
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.2', resolve));
    await start({ snapshotUrl: `http://127.0.0.2:${(other.address() as { port: number }).port}/snap` });
    expect(snapshot().capabilities.has('camera')).toBe(false);
    expect(await (connection as PrinterConnection).cameraSnapshot()).toBeNull();
    expect(asked).toBe(0);
    other.close();
  });

  it('refuses a redirect', async () => {
    fake = await startFakeOctoPrint();
    fake.redirectTo('http://127.0.0.2:1/');
    expect((await octoprintDriver.test(fake.config, testContext())).result).toBe('wrong_device');
  });

  it('refuses paths that leave the upload folder', async () => {
    await start();
    await expect((connection as PrinterConnection).deleteFile('../x.gcode')).rejects.toMatchObject({ code: 'invalid' });
  });

  it.each(['granted', 'denied'] as const)('asks for an application key: %s', async (decision) => {
    fake = await startFakeOctoPrint();
    const config = { ...fake.config, secrets: {} };
    const started = await authorize.start(config, testContext());
    expect(started?.confirmUrl).toBe(`http://127.0.0.1:${fake.config.port}/plugin/appkeys/auth/${started?.token}`);
    const token = started?.token as string;
    expect(await authorize.poll(config, token, testContext())).toEqual({ status: 'pending' });
    fake.decide(decision);
    expect(await authorize.poll(config, token, testContext())).toEqual(
      decision === 'granted' ? { status: 'granted', apiKey: fake.apiKey } : { status: 'denied' },
    );
    expect(await authorize.poll(config, '../../api', testContext())).toEqual({ status: 'denied' });
  });

  it('turns discovery answers into printers', () => {
    expect(foundPrinters([{ address: '10.0.0.6', name: 'octopi' }])).toEqual([
      { driver: 'octoprint', name: 'octopi', host: '10.0.0.6', port: null, serial: null, model: null },
    ]);
  });

  it('prefers what was pushed while it asked', async () => {
    await start();
    fake.print({ fileName: 'a.gcode' });
    fake.progress(50);
    await until(() => snapshot().progress === 50, 'the print');
    const inside = connection as unknown as {
      client: { get(path: string): Promise<unknown> };
      poll(): Promise<void>;
    };
    const get = inside.client.get.bind(inside.client);
    jest.spyOn(inside.client, 'get').mockImplementation(async (path) => {
      const answer = await get(path);
      fake.finish();
      await until(() => snapshot().state === 'finished', 'the pushed end');
      return answer;
    });
    const from = sink.length;
    await inside.poll();
    expect(sink.slice(from).map(({ state }) => state)).not.toContain('printing');
    expect(snapshot().state).toBe('finished');
  });
});
