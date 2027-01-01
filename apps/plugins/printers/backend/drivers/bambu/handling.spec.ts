import type { HandlingCommand, PrinterConnection } from '../contract';
import { testContext, until } from '../testing/driver-suite.test-cases';
import { bambuDriver } from './driver';
import { SETUPS, type Setup } from './fake-ams.test-utils';
import { FakeBambu, type FakeBambuOptions } from './fake-bambu.test-utils';
import { AXES } from '../../../shared/filament/limits';
import { moveTo } from '../../../shared/machine/axes';
import { calibrationReset, handlingRequest } from './handling';
import { bit, type Report } from './report';

const H2S = '093FAKE0000001';
const requested = (command: HandlingCommand, print: Report, active: number | null = null) =>
  handlingRequest(command, print, active).body;

describe('the requests for filament and movement', () => {
  it.each([
    [0, { ams_id: 0, slot_id: 0, target: 0 }],
    [3, { ams_id: 0, slot_id: 3, target: 3, tar_temp: 210 }],
    [5, { ams_id: 1, slot_id: 1, target: 5 }],
    [128, { ams_id: 128, slot_id: 0, target: 128 }],
    [254, { ams_id: 255, slot_id: 0, target: 255 }],
  ])('loads slot %i', (slot, body) => {
    expect(requested({ type: 'load', slot }, SETUPS.pro)).toMatchObject({ command: 'ams_change_filament', ...body });
  });

  it('heats to the middle of what the spools need', () => {
    expect(requested({ type: 'load', slot: 3 }, SETUPS.pro, 0)).toMatchObject({ curr_temp: 260, tar_temp: 210 });
  });

  it('names the external spool as older firmware does', () => {
    const body = { ams_id: 255, slot_id: 254, target: 254 };
    expect(requested({ type: 'load', slot: 254 }, SETUPS.spool)).toMatchObject(body);
  });

  it('unloads from the unit the filament came from', () => {
    expect(requested({ type: 'unload' }, SETUPS.pro, 5)).toMatchObject({ ams_id: 1, slot_id: 255, target: 255 });
    expect(requested({ type: 'unload' }, SETUPS.pro, 254)).toMatchObject({ ams_id: 255, target: 255 });
  });

  it('tells the material of a slot with the generic profile', () => {
    const command = { type: 'slot', slot: 1, material: 'PETG', color: '#0a2989' } as const;
    expect(requested(command, SETUPS.pro)).toMatchObject({
      command: 'ams_filament_setting',
      ams_id: 0,
      slot_id: 1,
      tray_id: 1,
      tray_info_idx: 'GFG99',
      tray_color: '0A2989FF',
      tray_type: 'PETG',
      nozzle_temp_min: 220,
      nozzle_temp_max: 270,
    });
    expect(requested({ ...command, slot: 254 }, SETUPS.pro)).toMatchObject({ ams_id: 255, slot_id: 0, tray_id: 254 });
    expect(() => requested({ ...command, material: 'PLA\nG28' }, SETUPS.pro)).toThrow('unknown material');
  });

  it('moves with the end stops switched on', () => {
    const move = (millimetres: number, print: Report) => requested({ type: 'move', axis: 'x', millimetres }, print);
    expect(move(-10, SETUPS.pro)).toMatchObject({ command: 'xyz_ctrl', axis: 'X', dir: -1, mode: 1 });
    expect(move(1, SETUPS.pro)).toMatchObject({ dir: 1, mode: 0 });
    // Newer firmware has no request for 50 mm, older none at all.
    for (const print of [SETUPS.pro, SETUPS.spool])
      expect(move(50, print)['param']).toBe(
        'M211 S\nM211 X1 Y1 Z1\nM1002 push_ref_mode\nG91\nG1 X50.0 F3000\nM1002 pop_ref_mode\nM211 R\n',
      );
    expect(requested({ type: 'home' }, SETUPS.pro)).toEqual({ command: 'back_to_center' });
    expect(requested({ type: 'home' }, SETUPS.spool)).toMatchObject({ command: 'gcode_line', param: 'G28\n' });
  });

  // On the wire both forms mean the same as G-code: towards plus, whether the bed moves or the head.
  it.each(AXES)('moves %s the way it was asked for, in both forms', (axis) => {
    for (const millimetres of [10, -10]) {
      const sign = Math.sign(millimetres);
      const command = { type: 'move', axis, millimetres } as const;
      expect(requested(command, SETUPS.pro)).toMatchObject({ axis: axis.toUpperCase(), dir: sign });
      expect(requested(command, SETUPS.spool)['param']).toContain(`G1 ${axis.toUpperCase()}${millimetres}.0 F`);
    }
  });

  it('brings the bed of an A1 to the front with a growing Y', () => {
    const { axis, sign } = moveTo('front', 'y');
    const print = { ...SETUPS.spool, fun: (1n << 38n).toString(16) };
    const command = { type: 'move', axis, millimetres: 10 * sign } as const;
    expect(requested(command, print)).toMatchObject({ command: 'xyz_ctrl', axis: 'Y', dir: 1 });
  });

  it('heats for a spool no more than the printer allows', () => {
    const hot = { ...SETUPS.pro, nozzle_temp_range: [0, 240] };
    expect(requested({ type: 'load', slot: 3 }, hot, 0)).toMatchObject({ curr_temp: 240, tar_temp: 210 });
  });

  it('forgets the pressure calibration of the filament a slot had before', () => {
    const print = { ...SETUPS.pro, cali_version: 0, nozzle_diameter: '0.4', device: undefined };
    const body = { command: 'extrusion_cali_sel', cali_idx: -1, filament_id: 'GFG99', nozzle_diameter: '0.4' };
    const reset = (slot: number, from: Report = print) => calibrationReset(slot, 'PETG', from)?.body ?? null;
    expect(reset(5)).toEqual({ ...body, ams_id: 1, slot_id: 1, tray_id: 5 });
    expect(reset(128)).toEqual({ ...body, ams_id: 128, slot_id: 0, tray_id: 128 });
    expect(reset(254)).toEqual({ ...body, ams_id: 255, slot_id: 0, tray_id: 255 });
    // Firmware that keeps none, and a nozzle nobody knows.
    expect(reset(5, { ...print, cali_version: -1 })).toBeNull();
    expect(reset(5, { ...print, cali_version: undefined })).toBeNull();
    expect(reset(5, { ...print, nozzle_diameter: undefined })).toBeNull();
  });

  it('reads no flag where there is none', () => {
    for (const index of [-1, 256, 0.5, Number.NaN]) expect(bit('ff', index)).toBeNull();
    expect(bit(undefined, 0)).toBeNull();
    expect([bit('5', 0), bit('5', 1)]).toEqual([true, false]);
  });

  it('extrudes and heats', () => {
    expect(requested({ type: 'extrude', millimetres: -10 }, SETUPS.pro)['param']).toBe('M83\nG0 E-10.0 F900\n');
    const heat = (heater: 'nozzle' | 'bed', print: Report) =>
      requested({ type: 'temperature', heater, celsius: 60 }, print);
    expect(heat('nozzle', SETUPS.pro)['param']).toBe('M104 S60\n');
    expect(heat('bed', SETUPS.pro)).toEqual({ command: 'set_bed_temp', temp: 60 });
    expect(heat('bed', SETUPS.spool)['param']).toBe('M140 S60\n');
  });
});

describe('filament and movement on a Bambu Lab printer', () => {
  let fake: FakeBambu;
  let connection: PrinterConnection;
  const snapshot = () => connection.snapshot();
  const start = async (options: FakeBambuOptions) => {
    fake = await FakeBambu.start(options);
    connection = bambuDriver.connect(fake.config, testContext(), () => undefined);
    await until(() => snapshot().online, 'online');
  };
  afterEach(async () => {
    await connection.close();
    await fake.stop();
  });

  const FILAMENT = ['load', 'filament-retry', 'extrude', 'nozzle-heat'];
  const EVERYWHERE = ['slot-settings', 'move', 'bed-heat'];
  it.each<[Setup, string, string[]]>([
    ['spool', '030FAKE0000001', [...FILAMENT, ...EVERYWHERE]],
    ['ams', '00MFAKE0000001', [...FILAMENT, ...EVERYWHERE, 'rfid', 'materials']],
    ['pro', H2S, [...FILAMENT, ...EVERYWHERE, 'rfid', 'drying', 'materials']],
    ['ht', H2S, [...FILAMENT, ...EVERYWHERE, 'rfid', 'drying', 'materials']],
    // Which nozzle is meant cannot be told.
    ['twoNozzles', '094FAKE0000001', [...EVERYWHERE, 'rfid', 'drying', 'materials']],
  ])('offers what a printer with "%s" can do', async (setup, serial, expected) => {
    await start({ setup, serial });
    const before = ['pause', 'cancel', 'start', 'upload', 'files', 'light', 'camera'];
    expect([...snapshot().capabilities].filter((item) => !before.includes(item)).sort()).toEqual([...expected].sort());
    expect(snapshot().bedAxis).toBe(setup === 'spool' ? 'y' : 'z');
  });

  it('says a change of filament was sent and shows it until it is done', async () => {
    await start({ setup: 'pro', serial: H2S });
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'sent' });
    expect(snapshot().filament.operation).not.toBeNull();
    await until(() => snapshot().filament.operation?.step === 'heating', 'heating');
    fake.endChange(1);
    await until(() => snapshot().filament.operation === null, 'the end');
    expect(snapshot().materials.find((slot) => slot.active)?.slot).toBe(1);
    expect(fake.requests.filter((item) => item.body['command'] === 'ams_change_filament')).toHaveLength(1);
  });

  it('says "sent" when nobody answers but the printer begins all the same', async () => {
    await start({ setup: 'pro', serial: H2S });
    fake.answer = null;
    const loading = connection.execute({ type: 'load', slot: 1 });
    await until(() => fake.requests.at(-1)?.body['command'] === 'ams_change_filament', 'the request');
    fake.push({ ams_status: 0x0102 });
    expect(await loading).toEqual({ outcome: 'sent' });
    expect(snapshot().filament.operation?.step).toBe('heating');
  }, 20_000);

  it('resets the calibration once the printer took the material', async () => {
    await start({ setup: 'ams', serial: '00MFAKE0000001' });
    const sent = () => fake.requests.map(({ body }) => body['command']).slice(-2);
    const change = { type: 'slot', slot: 1, material: 'PETG', color: '#0a2989' } as const;
    fake.push({ cali_version: 0, nozzle_diameter: '0.4', nozzle_temper: 30 });
    await until(() => snapshot().temperatures.nozzle === 30, 'the report');
    expect(await connection.execute(change)).toEqual({ outcome: 'confirmed' });
    expect(sent()).toEqual(['ams_filament_setting', 'extrusion_cali_sel']);
    fake.answer = { result: 'fail', reason: '' };
    const before = fake.requests.length;
    expect((await connection.execute(change)).outcome).toBe('rejected');
    expect(fake.requests).toHaveLength(before + 1);
  });

  it('tells a refused change of filament, and says when it does not answer and does nothing', async () => {
    await start({ setup: 'pro', serial: H2S });
    fake.answer = { result: 'fail', reason: 'busy' };
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'rejected' });
    expect(snapshot().filament.operation).toBeNull();
    fake.answer = null;
    expect((await connection.execute({ type: 'unload' })).outcome).toBe('unconfirmed');
    expect(snapshot().filament.operation).toBeNull();
    expect((await connection.execute({ type: 'move', axis: 'x', millimetres: 1 })).outcome).toBe('unconfirmed');
  }, 20_000);

  it('shows a changed slot, homing, heating and drying as reported', async () => {
    await start({ setup: 'pro', serial: H2S });
    await connection.execute({ type: 'slot', slot: 1, material: 'PETG', color: '#0a2989' });
    await until(() => snapshot().materials[1].type === 'PETG', 'the material');
    expect(snapshot().materials[1].color).toBe('#0a2989');
    await connection.execute({ type: 'slot', slot: 254, material: 'TPU', color: '#ffffff' });
    await until(() => snapshot().materials[4].type === 'TPU', 'the external spool');
    expect(snapshot().homed).toBe(false);
    await connection.execute({ type: 'home' });
    await until(() => snapshot().homed === true, 'homed');
    await connection.execute({ type: 'temperature', heater: 'nozzle', celsius: 220 });
    await until(() => snapshot().temperatures.nozzleTarget === 220, 'the target');
    await connection.execute({ type: 'dry', changer: 0, temperature: 55, hours: 8 });
    await until(() => snapshot().filament.changers[0].drying?.active === true, 'drying');
    expect(snapshot().filament.changers[0].drying?.minutesLeft).toBe(480);
    await connection.execute({ type: 'dry-stop', changer: 0 });
    await until(() => snapshot().filament.changers[0].drying?.active === false, 'the end of drying');
    await connection.execute({ type: 'rfid', slot: 3 });
    expect(fake.requests.at(-1)?.body).toMatchObject({ command: 'ams_get_rfid', ams_id: 0, slot_id: 3 });
  });

  it('knows how hot the bed of a small printer gets, which its firmware does not say', async () => {
    await start({ setup: 'spool', serial: '030FAKE0000001' });
    expect(snapshot().maxTemperatures.bed).toBe(80);
  });

  it('calls a question about filament no fault of the machine, but everything else', async () => {
    await start({ setup: 'pro', serial: H2S });
    const serious = () => snapshot().faults.filter(({ severity }) => severity === 'serious').length;
    fake.push({ ams_status: 0x0105, print_error: 0x07ff8007 });
    await until(() => snapshot().filament.problem !== null, 'the question');
    expect(snapshot().faults).toHaveLength(1);
    expect(serious()).toBe(0);
    fake.push({ print_error: 0x03008000 });
    await until(() => serious() === 1, 'the fault');
  });

  it('goes on after a filament problem', async () => {
    await start({ setup: 'pro', serial: H2S });
    fake.push({ ams_status: 0x0105, print_error: 0x07ff8007 });
    await until(() => snapshot().filament.problem !== null, 'the problem');
    await connection.execute({ type: 'retry' });
    expect(fake.requests.at(-1)?.body).toMatchObject({ command: 'ams_control', param: 'resume' });
    await until(() => snapshot().filament.problem === null, 'going on');
    await connection.execute({ type: 'done' });
    expect(fake.requests.at(-1)?.body).toMatchObject({ param: 'done' });
    await connection.execute({ type: 'abort' });
    expect(fake.requests.at(-1)?.body).toMatchObject({ param: 'abort' });
  });

  it('starts a print from the external spool with a mapping stored earlier', async () => {
    await start({ setup: 'pro', serial: H2S });
    await connection.execute({ type: 'start', path: '/box.gcode.3mf', materialMapping: [254] });
    expect(fake.requests.at(-1)?.body).toMatchObject({ command: 'project_file', use_ams: false });
  });
});
