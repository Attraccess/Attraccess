import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DriverConfig, type PrinterConnection, PrinterError } from '../contract';
import { runDriverContract, testContext, until } from '../testing/driver-suite.test-cases';
import { bambuDriver } from './driver';
import { FAKE_PICTURE, FakeBambu, type FakeBambuOptions } from './fake-bambu.test-utils';
import { createFakeCertificate } from './fake-net.test-utils';

runDriverContract(bambuDriver, { driverId: 'bambu', start: () => FakeBambu.start() });

describe('bambu driver', () => {
  let fake: FakeBambu;
  let connection: PrinterConnection | null = null;

  const open = async (options: FakeBambuOptions = {}, change: (config: DriverConfig) => void = () => undefined) => {
    fake = await FakeBambu.start(options);
    const config = fake.config;
    change(config);
    connection = bambuDriver.connect(config, testContext(), () => undefined);
    return connection;
  };
  const ready = async (options: FakeBambuOptions = {}) => {
    const opened = await open(options);
    await until(() => opened.snapshot().online, 'online');
    return opened;
  };
  const snapshot = () => (connection as PrinterConnection).snapshot();

  afterEach(async () => {
    await connection?.close();
    connection = null;
    await fake.stop();
  });

  it('merges deltas, falsy values included', async () => {
    await ready();
    fake.print({ fileName: 'a.gcode' });
    fake.progress(40);
    await until(() => snapshot().progress === 40, '40 %');
    fake.progress(0);
    await until(() => snapshot().progress === 0, '0 %');
    expect(snapshot().state).toBe('printing');
    expect(snapshot().temperatures.nozzle).toBe(220);
    // The A1 mini has no chamber sensor.
    expect(snapshot().temperatures.chamber).toBeNull();
  });

  it('subscribes to the report topic only', async () => {
    await ready();
    expect(fake.mqtt.subscriptions).toEqual([`device/${fake.serial}/report`]);
  });

  it('comes back after the printer sent something that is not MQTT', async () => {
    const opened = await ready();
    fake.mqtt.garbage();
    await until(() => !opened.snapshot().online, 'offline');
    await until(() => opened.snapshot().online, 'online again');
  });

  it('knows the file of a job that the printer names with its extension', async () => {
    const opened = await ready();
    const started = opened.execute({ type: 'start', path: '/cache/benchy.gcode.3mf' });
    await until(() => snapshot().state === 'printing', 'printing');
    await started;
    fake.push({ subtask_name: 'benchy.gcode', gcode_file: 'Metadata/plate_1.gcode' });
    fake.progress(5);
    await until(() => snapshot().progress === 5, '5 %');
    expect(snapshot().job).toMatchObject({ fileName: 'benchy.gcode.3mf', filePath: '/cache/benchy.gcode.3mf' });
  });

  it('has no time left once the job is cancelled, whatever the firmware still says', async () => {
    await ready();
    fake.print({ fileName: 'a.gcode' });
    fake.push({ gcode_state: 'FAILED', mc_remaining_time: 3 });
    await until(() => snapshot().state === 'cancelled' || snapshot().state === 'failed', 'ended');
    expect(snapshot().remainingSeconds).toBeNull();
  });

  it('calls a cancelled print cancelled although an old serious message still stands', async () => {
    const old = { attr: 0x0c00_0100, code: 0x0002_001b };
    await ready();
    fake.push({ hms: [old] });
    fake.print({ fileName: 'a.gcode' });
    await until(() => snapshot().state === 'printing', 'printing');
    fake.push({ gcode_state: 'FAILED', print_error: 0 });
    await until(() => snapshot().state === 'cancelled' || snapshot().state === 'failed', 'ended');
    expect(snapshot().state).toBe('cancelled');
  });

  it('calls a print failed when a serious message came up while it ran', async () => {
    await ready();
    fake.print({ fileName: 'a.gcode' });
    await until(() => snapshot().state === 'printing', 'printing');
    fake.push({ gcode_state: 'FAILED', print_error: 0, hms: [{ attr: 0x0300_0100, code: 0x0001_0001 }] });
    await until(() => snapshot().state === 'cancelled' || snapshot().state === 'failed', 'ended');
    fake.push({ mc_percent: 1 });
    await until(() => snapshot().progress === 1, 'next report');
    expect(snapshot().state).toBe('failed');
  });

  it('keeps a finished job until the next one', async () => {
    await ready();
    fake.print({ fileName: 'a.gcode' });
    fake.finish();
    await until(() => snapshot().state === 'finished', 'finished');
    fake.push({ gcode_state: 'IDLE', mc_percent: 0 });
    await until(() => snapshot().progress === 0, 'idle report');
    expect(snapshot().state).toBe('finished');
  });

  it('does not take what is left of the finished job for the next one', async () => {
    await ready();
    fake.print({ fileName: 'a.gcode' });
    fake.finish();
    await until(() => snapshot().progress === 100, 'finished');
    // The deltas of the next start name neither progress nor layer.
    fake.push({ gcode_state: 'PREPARE', subtask_name: 'b' });
    await until(() => snapshot().state === 'preparing', 'preparing');
    expect(snapshot().progress).toBe(0);
    // Material is estimated from where printing begins, not from this percentage of time.
    expect(snapshot().progressIncludesStart).toBe(true);
    fake.push({ gcode_state: 'RUNNING', stg_cur: 0 });
    await until(() => snapshot().state === 'printing', 'printing');
    // The printer does not repeat an unchanged 0: the bar is there from the start.
    expect(snapshot().progress).toBe(0);
    expect(snapshot().layer).not.toBe(100);
  });

  it('reports a printer without Developer Mode as status only', async () => {
    const opened = await ready({ fun: '3EC1AFFF9CFF' });
    expect(snapshot().controllable).toBe(false);
    expect(await opened.execute({ type: 'pause' })).toEqual({ outcome: 'refused', reason: 'developer_mode_required' });
    expect((await bambuDriver.test(fake.config, testContext())).result).toBe('status_only');
    fake.push({ fun: '3EC18FFF9CFF' });
    await until(() => snapshot().controllable, 'controllable');
  });

  it('learns from a refused command that it can only watch', async () => {
    const opened = await ready();
    fake.answer = { result: 'failed', reason: 'mqtt message verify failed', err_code: 84033543 };
    expect(await opened.execute({ type: 'light', on: true })).toEqual({
      outcome: 'rejected',
      reason: 'developer_mode_required',
    });
    expect(snapshot().controllable).toBe(false);
  });

  it('tells a refused and an unanswered command apart', async () => {
    const opened = await ready();
    fake.answer = { result: 'fail', reason: 'busy' };
    expect(await opened.execute({ type: 'pause' })).toEqual({ outcome: 'rejected' });
    fake.answer = null;
    expect((await opened.execute({ type: 'pause' })).outcome).toBe('unconfirmed');
    expect(fake.requests.filter((item) => item.body['command'] === 'pause')).toHaveLength(2);
  });

  it('starts a 3MF with plate and material mapping', async () => {
    const opened = await ready();
    const result = await opened.execute({
      type: 'start',
      path: '/cache/Box v2.gcode.3mf',
      plate: 2,
      materialMapping: [1, -1],
    });
    expect(result.outcome).toBe('confirmed');
    expect(fake.requests.at(-1)?.body).toMatchObject({
      command: 'project_file',
      param: 'Metadata/plate_2.gcode',
      url: 'ftp:///cache/Box v2.gcode.3mf',
      subtask_name: 'Box v2',
      use_ams: true,
      ams_mapping: [1, -1],
    });
    await until(() => snapshot().job?.fileName === 'Box v2.gcode.3mf', 'the job');
    expect(snapshot().job?.filePath).toBe('/cache/Box v2.gcode.3mf');
    expect((await opened.execute({ type: 'start', path: '/x.3mf' })).reason).toBe('busy');
  });

  it('uses file:///sdcard on an X1 and the external spool without AMS', async () => {
    const opened = await ready({ serial: '00MFAKE0000001' });
    expect(snapshot().capabilities.has('camera')).toBe(false);
    expect(snapshot().temperatures.chamber).toBe(5);
    expect(await opened.cameraSnapshot()).toBeNull();
    await opened.execute({ type: 'start', path: '/a.3mf', materialMapping: [254] });
    expect(fake.requests.at(-1)?.body).toMatchObject({ url: 'file:///sdcard/a.3mf', use_ams: false });
  });

  it('refuses paths outside the storage', async () => {
    const opened = await ready();
    await expect(opened.deleteFile('/../secret.gcode')).rejects.toBeInstanceOf(PrinterError);
    expect((await opened.execute({ type: 'start', path: '/logs/a.gcode' })).outcome).toBe('refused');
  });

  it('lists the AMS slots and the external spool, updating one tray at a time', async () => {
    await ready();
    fake.push({
      ams: {
        ams: [{ id: '0', tray: [{ id: '0', tray_type: 'PLA', tray_color: 'FF0000FF' }, { id: '1' }] }],
        ams_exist_bits: '1',
        tray_exist_bits: '1',
      },
    });
    await until(() => snapshot().materials.length === 3, 'slots');
    expect(snapshot().capabilities.has('materials')).toBe(true);
    fake.mqtt.report({
      print: { command: 'push_status', ams: { ams: [{ id: '0', tray: [{ id: '0', tray_color: '00FF00FF' }] }] } },
    });
    await until(() => snapshot().materials[0].color === '#00ff00', 'new colour');
    expect(snapshot().materials).toMatchObject([
      { slot: 0, name: 'A1', type: 'PLA', color: '#00ff00', loaded: true },
      { slot: 1, name: 'A2', type: null, color: null, loaded: false },
      { slot: 254, name: 'External spool', type: 'PLA', color: '#ffffff', loaded: true },
    ]);
  });

  it('tells the nozzle that is fitted, and nothing that cannot be one', async () => {
    await ready();
    expect(snapshot().nozzleDiameter).toBeNull();
    // As the H2 series says it.
    fake.push({ device: { nozzle: { info: [{ id: 0, diameter: 0.6 }] } } });
    await until(() => snapshot().nozzleDiameter === 0.6, '0.6 mm');
    fake.push({ nozzle_diameter: '0.4' });
    await until(() => snapshot().nozzleDiameter === 0.4, '0.4 mm');
    fake.push({ nozzle_diameter: '40' });
    await until(() => snapshot().nozzleDiameter === null, 'nothing');
  });

  it('goes offline after silence', async () => {
    await ready();
    fake.mute = true;
    await until(() => !snapshot().online, 'offline');
  });

  it('gives one camera picture', async () => {
    const opened = await ready();
    expect(await opened.cameraSnapshot()).toEqual({ contentType: 'image/jpeg', data: FAKE_PICTURE });
  });

  it('reads what the file of a job says', async () => {
    const opened = await ready();
    const directory = await mkdtemp(join(tmpdir(), 'bambu-spec-'));
    const local = join(directory, 'a.gcode');
    await writeFile(local, '; filament used [g] = 12.5\n; filament_type = PETG\n');
    await opened.uploadFile(local, 'Teil.gcode');
    await rm(directory, { recursive: true, force: true });
    const job = { id: null, fileName: 'Teil', filePath: null };
    expect(await opened.jobMetadata(job)).toMatchObject({ grams: 12.5, materialType: 'PETG' });
    expect(await opened.jobMetadata({ id: null, fileName: 'unknown', filePath: null })).toBeNull();
  });

  it('refuses another certificate than the pinned one before sending the access code', async () => {
    const other = await createFakeCertificate();
    const opened = await open({}, (config) => (config.pinnedCertificate = other.fingerprint));
    await until(() => snapshot().faults.some((fault) => fault.code === 'certificate_changed'), 'the fault');
    expect(snapshot().online).toBe(false);
    await expect(opened.listFiles()).rejects.toBeInstanceOf(PrinterError);
    expect(await opened.cameraSnapshot()).toBeNull();
    const tested = await bambuDriver.test({ ...fake.config, pinnedCertificate: other.fingerprint }, testContext());
    expect(tested).toMatchObject({ result: 'auth_failed', certificate: fake.certificate.fingerprint });
    expect(fake.mqtt.logins).toEqual([]);
    expect(fake.ftps.logins).toEqual([]);
  });

  it('refuses a data connection with another certificate', async () => {
    const opened = await ready();
    fake.ftps.files.set('/a.gcode', Buffer.from('G28'));
    fake.ftps.dataCertificate = await createFakeCertificate();
    await expect(opened.listFiles()).rejects.toBeInstanceOf(PrinterError);
  });

  it('tells the certificate and a serial number nobody answers to', async () => {
    fake = await FakeBambu.start();
    const unpinned = { ...fake.config, pinnedCertificate: null };
    expect(await bambuDriver.test(unpinned, testContext())).toMatchObject({
      result: 'ok',
      model: 'A1 mini',
      certificate: fake.certificate.fingerprint,
    });
    const other = { ...unpinned, options: { ...unpinned.options, serial: '030OTHER' } };
    expect((await bambuDriver.test(other, testContext())).result).toBe('wrong_device');
  });

  it('reads the file of every job anew, also of one with the same name', async () => {
    const opened = await ready();
    const file = (grams: number) => Buffer.from(`; filament used [g] = ${grams}\n`);
    const weigh = async () => {
      fake.print({ fileName: 'Cube' });
      await until(() => snapshot().state === 'printing', 'the print');
      const job = snapshot().job;
      const metadata = job && (await opened.jobMetadata(job));
      // The same job is read once.
      if (metadata) fake.ftps.files.set('/cache/Cube.gcode', file(1));
      expect(job && (await opened.jobMetadata(job))).toEqual(metadata);
      return metadata?.grams ?? null;
    };
    const finish = async () => {
      fake.finish();
      await until(() => snapshot().state === 'finished', 'the end');
    };
    expect(await weigh()).toBeNull();
    // The file was still on its way.
    fake.ftps.files.set('/cache/Cube.gcode', file(10));
    const job = snapshot().job;
    expect(job && (await opened.jobMetadata(job))?.grams).toBe(10);
    await finish();
    fake.ftps.files.set('/cache/Cube.gcode', file(100));
    expect(await weigh()).toBe(100);

    // The next one began while there was no contact.
    fake.ftps.files.set('/cache/Cube.gcode', file(50));
    await fake.setOffline(true);
    await until(() => !snapshot().online, 'offline');
    await fake.setOffline(false);
    await until(() => snapshot().online, 'online again');
    const next = snapshot().job;
    expect(next && (await opened.jobMetadata(next))?.grams).toBe(50);
  });

  it('knows the path of a job only when it was started here', async () => {
    const opened = await ready();
    await opened.execute({ type: 'start', path: '/Cube.gcode', plate: 1 });
    await until(() => snapshot().state === 'printing', 'the print');
    expect(snapshot().job?.filePath).toBe('/Cube.gcode');
    fake.finish();
    await until(() => snapshot().state === 'finished', 'the end');
    fake.print({ fileName: 'Cube' });
    await until(() => snapshot().state === 'printing', 'the next print');
    expect(snapshot().job?.filePath).toBeNull();
  });
});
