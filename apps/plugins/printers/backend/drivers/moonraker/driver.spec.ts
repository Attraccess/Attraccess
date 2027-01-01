import { createServer } from 'node:http';
import type { PrinterConnection, PrinterSnapshot } from '../contract';
import { buildQuery, parseReply } from '../shared/mdns';
import { snapshotUrls } from '../shared/webcam';
import { runDriverContract, testContext, until } from '../testing/driver-suite.test-cases';
import { foundPrinters, identityOf, moonrakerDriver } from './driver';
import { startFakeMoonraker, type FakeMoonraker, type FakeMoonrakerOptions } from './fake-moonraker.test-utils';
import { measuredGrams, printerAway } from './status';

runDriverContract(moonrakerDriver, { driverId: 'moonraker', start: () => startFakeMoonraker() });

describe('moonraker driver', () => {
  let fake: FakeMoonraker;
  let connection: PrinterConnection | null = null;
  let sink: PrinterSnapshot[] = [];
  const snapshot = () => (connection as PrinterConnection).snapshot();

  const start = async (options: FakeMoonrakerOptions = {}) => {
    fake = await startFakeMoonraker(options);
    sink = [];
    connection = moonrakerDriver.connect(fake.config, testContext(), (next) => sink.push(next));
    await until(() => snapshot().online && snapshot().state !== null, 'connected');
    return connection;
  };

  afterEach(async () => {
    await connection?.close();
    connection = null;
    await fake?.stop();
  });

  it('merges status deltas into what it knows', async () => {
    await start();
    fake.print({ fileName: 'a.gcode', grams: 40, durationSeconds: 3600 });
    await until(() => snapshot().state === 'printing', 'printing');
    fake.change({ extruder: { temperature: 199 }, print_stats: { info: { current_layer: 3, total_layer: 10 } } });
    await until(() => snapshot().temperatures.nozzle === 199, 'the delta');
    expect(snapshot().temperatures).toMatchObject({ nozzleTarget: 210, bed: 60, chamber: 25 });
    expect(snapshot()).toMatchObject({ layer: 3, totalLayers: 10 });
    expect(snapshot().job?.filePath).toBe('a.gcode');
  });

  it('converts the filament used to grams with the file metadata', async () => {
    await start({ filamentTotal: 8000 });
    fake.print({ fileName: 'a.gcode', grams: 40, durationSeconds: 3600 });
    fake.progress(25);
    await until(() => snapshot().measuredGrams === 10, 'grams');
    expect(snapshot().remainingSeconds).toBe(3600 - 26);
    expect(measuredGrams(100, { filament_total: 0, filament_weight_total: 4 })).toBeNull();
    expect(measuredGrams(100, null)).toBeNull();
    expect(await snapshotJobMetadata()).toEqual({
      grams: 40,
      durationSeconds: 3600,
      materialType: 'PLA',
      printerModel: null,
    });
  });

  const snapshotJobMetadata = () =>
    (connection as PrinterConnection).jobMetadata({ id: null, fileName: 'a.gcode', filePath: 'a.gcode' });

  it('reports an error while Klipper is shut down and recovers when it is ready', async () => {
    await start();
    fake.klippy('shutdown');
    await until(() => snapshot().state === 'error', 'error');
    await until(() => snapshot().faults[0]?.text.en === 'MCU shutdown: Timer too close', 'the reason');
    expect(snapshot().faults[0]).toMatchObject({ code: 'klippy.shutdown', severity: 'serious' });
    expect(snapshot().online).toBe(true);
    fake.klippy('ready');
    await until(() => snapshot().state === 'idle' && snapshot().faults.length === 0, 'ready again');
  });

  it('counts a printer without power as offline, without an error', async () => {
    await start();
    fake.print({ fileName: 'a.gcode' });
    await until(() => snapshot().state === 'printing', 'printing');
    fake.klippy('shutdown', "Lost communication with MCU 'mcu'\nOnce the underlying issue is corrected, ...");
    await until(() => !snapshot().online, 'offline');
    expect(sink.some((item) => item.state === 'error')).toBe(false);
    // The print that was running is over.
    expect(sink.at(-2)).toMatchObject({ online: true, state: 'failed', job: { fileName: 'a.gcode' } });
    fake.klippy('ready');
    await until(() => snapshot().online, 'back');
  });

  it('tells a printer that is away from one with an error', () => {
    const away = (state: string, message: string | null = null) => printerAway({ state, message });
    expect(away('startup')).toBe(true);
    expect(away('disconnected')).toBe(true);
    expect(away('error', "mcu 'mcu': Unable to connect")).toBe(true);
    expect(away('error', "Option 'step_pin' in section 'stepper_x' must be specified")).toBe(false);
    expect(away('shutdown', 'Heater extruder not heating at expected rate')).toBe(false);
    expect(away('ready', 'Printer is ready')).toBe(false);
  });

  it('keeps a result until the next job and does not repeat identical reports', async () => {
    await start();
    fake.print({ fileName: 'a.gcode' });
    fake.finish();
    await until(() => snapshot().state === 'finished', 'finished');
    fake.change({ print_stats: { state: 'standby', filename: '' } });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(snapshot().state).toBe('finished');
    const count = sink.length;
    fake.raw(JSON.stringify({ jsonrpc: '2.0', method: 'notify_status_update', params: [{}, 1] }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(sink).toHaveLength(count);
  });

  it('copes with garbage and with a message that is too large', async () => {
    await start();
    fake.raw('not json');
    fake.raw('[1,2]');
    fake.raw(JSON.stringify({ method: 'notify_status_update', params: 'x' }));
    fake.raw('x'.repeat(5 * 1024 * 1024));
    await until(() => !snapshot().online, 'dropped');
    await until(() => snapshot().online, 'back');
  });

  it('does not send job commands that have nothing to act on', async () => {
    await start();
    for (const type of ['pause', 'resume', 'cancel'] as const)
      expect((await (connection as PrinterConnection).execute({ type })).outcome).toBe('refused');
    expect(fake.requests.filter((request) => request.path.startsWith('/printer/print/'))).toEqual([]);
  });

  it.each(['power', 'pin'] as const)('switches a %s light', async (light) => {
    await start({ light });
    expect(snapshot().capabilities.has('light')).toBe(true);
    await (connection as PrinterConnection).execute({ type: 'light', on: true });
    await until(() => snapshot().light === true, 'on');
  });

  it('has no light capability without a light', async () => {
    await start({ light: 'none' });
    expect(snapshot().capabilities.has('light')).toBe(false);
  });

  it('takes a picture from the printer only, without the API key', async () => {
    await start();
    expect((await (connection as PrinterConnection).cameraSnapshot())?.contentType).toBe('image/jpeg');
    expect(fake.requests.filter((request) => request.path.startsWith('/webcam/'))).toEqual([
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
    const url = `http://127.0.0.2:${(other.address() as { port: number }).port}/snap`;
    await start({ webcamUrl: url });
    expect(snapshot().capabilities.has('camera')).toBe(false);
    expect(await (connection as PrinterConnection).cameraSnapshot()).toBeNull();
    expect(asked).toBe(0);
    other.close();
  });

  it('resolves snapshot URLs against the printer host', () => {
    const urls = (value: string) => snapshotUrls(value, 'printer.lan', 7125).map(String);
    expect(urls('/webcam/?action=snapshot')).toEqual([
      'http://printer.lan:7125/webcam/?action=snapshot',
      'http://printer.lan/webcam/?action=snapshot',
    ]);
    expect(urls('http://127.0.0.1:8080/s')).toEqual(['http://printer.lan:8080/s']);
    expect(urls('http://PRINTER.lan/s')).toEqual(['http://printer.lan/s']);
    for (const bad of ['http://evil.lan/s', '//evil.lan/s', 'http://a:b@printer.lan/s', 'file:///etc/passwd', ''])
      expect(urls(bad)).toEqual([]);
  });

  it('refuses a redirect', async () => {
    fake = await startFakeMoonraker();
    fake.redirectTo('http://127.0.0.2:1/');
    expect((await moonrakerDriver.test(fake.config, testContext())).result).toBe('wrong_device');
  });

  it('refuses paths that leave the gcode folder', async () => {
    await start();
    await expect((connection as PrinterConnection).deleteFile('../config/printer.cfg')).rejects.toMatchObject({
      code: 'invalid',
    });
    const result = await (connection as PrinterConnection).execute({ type: 'start', path: '../x.gcode' });
    expect(result.outcome).toBe('refused');
  });

  it('reads the identity and discovery answers', () => {
    expect(
      identityOf({ system_info: { cpu_info: { serial_number: '0000' }, network: { eth0: { mac_address: 'aa:bb' } } } }),
    ).toBe('AA:BB');
    expect(identityOf(null)).toBeNull();
    expect(buildQuery('_moonraker._tcp.local').length).toBeGreaterThan(12);
    expect(parseReply(Buffer.from('garbage'), '_moonraker._tcp.local')).toEqual([]);
    expect(foundPrinters([{ address: '10.0.0.5', name: 'voron' }])).toEqual([
      { driver: 'moonraker', name: 'voron', host: '10.0.0.5', port: null, serial: null, model: null },
    ]);
  });

  it('asks again when Klipper is ready but could not be listened to', async () => {
    await start();
    fake.klippy('disconnected');
    await until(() => !snapshot().online, 'offline');
    const inside = connection as unknown as { socket: { call(method: string, params?: object): Promise<unknown> } };
    const { socket } = inside;
    const call = socket.call.bind(socket);
    let busy = true;
    const refused = jest.fn(() => Promise.reject(new Error('timeout')));
    jest
      .spyOn(socket, 'call')
      .mockImplementation((method, params) =>
        busy && method === 'printer.objects.list' ? refused() : call(method, params),
      );
    // Moonraker itself is never quiet.
    Object.defineProperty(connection, 'lastHeard', { get: () => Date.now(), set: () => undefined });
    fake.klippy('ready');
    await until(() => refused.mock.calls.length > 0, 'the failure');
    await new Promise((resolve) => setTimeout(resolve, 50));
    busy = false;
    await until(() => snapshot().online, 'online again');
  });
});
