// The command that starts a print, as each family of Bambu Lab printers takes it.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrinterConnection } from '../contract';
import { testContext, until } from '../testing/driver-suite.test-cases';
import { startRequest, type StartCommand } from './commands';
import { bambuDriver } from './driver';
import { FakeBambu } from './fake-bambu.test-utils';
import { storedName } from './files';
import { modelOfSerial } from './models';

const start = (
  serial: string,
  command: Partial<StartCommand> = {},
  { hasAms = true, external = null as number | null } = {},
) => {
  const request = startRequest(
    { type: 'start', path: '/a.gcode.3mf', ...command },
    modelOfSerial(serial),
    hasAms,
    external,
  );
  return request.request.body as Record<string, unknown>;
};

describe('starting a 3MF', () => {
  it.each([
    ['H2S', '093'],
    ['H2D', '094'],
    ['H2C', '31B'],
    ['H2D Pro', '239'],
    ['P2S', '22E'],
    ['an unknown printer', 'ZZZ'],
  ])('%s: from ftp:///, with ids of its own and the calibrations as numbers', (_name, serial) => {
    const body = start(serial, { materialMapping: [3] });
    expect(body).toMatchObject({
      url: 'ftp:///a.gcode.3mf',
      file: 'a.gcode.3mf',
      bed_leveling: 1,
      auto_bed_leveling: 1,
      extrude_cali_flag: 0,
      flow_cali: 0,
      timelapse: 0,
      use_ams: true,
      ams_mapping: [3],
      ams_mapping2: [{ ams_id: 0, slot_id: 3 }],
    });
    const id = Number(body['subtask_id']);
    expect(Number.isInteger(id) && id > 0 && id < 2 ** 31).toBe(true);
    expect(start(serial)['subtask_id']).not.toBe(body['subtask_id']);
  });

  it.each([
    ['X1 Carbon', '00M'],
    ['X1', '00W'],
    ['X1E', '03W'],
  ])('%s: from file:///sdcard/', (_name, serial) => {
    const body = start(serial);
    expect(body['url']).toBe('file:///sdcard/a.gcode.3mf');
    expect(body).not.toHaveProperty('auto_bed_leveling');
  });

  it.each([
    ['A1 mini', '030'],
    ['A1', '039'],
    ['P1P', '01S'],
    ['P1S', '01P'],
  ])('%s: as before', (_name, serial) => {
    expect(start(serial, { plate: 2, materialMapping: [1, -1] })).toEqual({
      command: 'project_file',
      param: 'Metadata/plate_2.gcode',
      url: 'ftp:///a.gcode.3mf',
      subtask_name: 'a',
      project_id: '0',
      profile_id: '0',
      task_id: '0',
      subtask_id: '0',
      md5: '',
      bed_type: 'auto',
      timelapse: false,
      bed_levelling: true,
      flow_cali: false,
      vibration_cali: true,
      layer_inspect: false,
      use_ams: true,
      ams_mapping: [1, -1],
    });
  });

  it('names units, AMS HT and unused materials to an H2S', () => {
    expect(start('093', { materialMapping: [5, -1, 128] })).toMatchObject({
      ams_mapping: [5, -1, 128],
      ams_mapping2: [
        { ams_id: 1, slot_id: 1 },
        { ams_id: 255, slot_id: 255 },
        { ams_id: 128, slot_id: 0 },
      ],
    });
  });

  it('gives the external spool the number the printer reported', () => {
    const spool = { materialMapping: [254] };
    expect(start('093', spool, { external: 255 })).toMatchObject({
      use_ams: false,
      ams_mapping: [255],
      ams_mapping2: [{ ams_id: 255, slot_id: 0 }],
    });
    expect(start('22E', spool)).toMatchObject({ ams_mapping: [254], ams_mapping2: [{ ams_id: 254, slot_id: 0 }] });
    // With two holders only the pair says which one.
    expect(start('094', spool, { external: 254 })).toMatchObject({
      ams_mapping: [-1],
      ams_mapping2: [{ ams_id: 254, slot_id: 0 }],
    });
    expect(start('093', {}, { hasAms: false, external: 255 })).toMatchObject({ ams_mapping: [255] });
  });
});

describe('an H2S', () => {
  let fake: FakeBambu;
  let connection: PrinterConnection;
  let folder: string;
  const errorText = (code: string) =>
    code === '05004002' ? { en: 'Made-up path text.', de: 'Erfundener Pfadtext.' } : null;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'h2s-'));
    fake = await FakeBambu.start({ serial: '093FAKE0000001' });
    connection = bambuDriver.connect(fake.config, { ...testContext(), errorText }, () => undefined);
    await until(() => connection.snapshot().online, 'online');
  });
  afterEach(async () => {
    await connection.close();
    await fake.stop();
    await rm(folder, { recursive: true, force: true });
  });

  it('prints from its external spool, which it calls 255', async () => {
    fake.push({ vir_slot: [{ id: '255', tray_type: 'PETG', tray_color: '00FF00FF', tray_info_idx: 'GFG99' }] });
    await until(() => connection.snapshot().materials.at(-1)?.type === 'PETG', 'the spool');
    expect(connection.snapshot().materials).toEqual([
      expect.objectContaining({ slot: 254, type: 'PETG', filamentId: 'GFG99', loaded: true }),
    ]);
    const result = await connection.execute({ type: 'start', path: '/a.gcode.3mf', materialMapping: [254] });
    expect(result.outcome).toBe('confirmed');
    expect(fake.requests.at(-1)?.body).toMatchObject({ ams_mapping: [255], use_ams: false });
  });

  it('stores a name every firmware takes and still shows the one of the file', async () => {
    const local = join(folder, 'x.3mf');
    await writeFile(local, 'x');
    const path = await connection.uploadFile(local, 'Größe 2 für Büro.gcode.3mf');
    expect(path).toMatch(/^\/[\w.-]+\.gcode\.3mf$/);
    await connection.execute({ type: 'start', path, name: 'Größe 2 für Büro.gcode.3mf' });
    expect(fake.requests.at(-1)?.body).toMatchObject({
      url: `ftp://${path}`,
      subtask_name: 'Größe 2 für Büro',
    });
  });

  it('says why it refused, with and without a text for the number', async () => {
    const page = expect.objectContaining({ de: 'https://wiki.bambulab.com/de/hms/error-code' });
    fake.answer = { result: 'fail', reason: 'secret details', err_code: 0x05004002 };
    expect(await connection.execute({ type: 'start', path: '/a.3mf' })).toEqual({
      outcome: 'rejected',
      refusal: { code: '0500-4002', text: errorText('05004002'), url: page },
    });
    fake.answer = { result: 'fail', err_code: 0x05004003 };
    expect(await connection.execute({ type: 'start', path: '/a.3mf' })).toEqual({
      outcome: 'rejected',
      refusal: { code: '0500-4003', text: null, url: page },
    });
  });
});

describe('storedName', () => {
  it.each([
    ['Box.gcode.3mf', 'Box.gcode.3mf'],
    ['Box v2.gcode.3mf', 'Box_v2.gcode.3mf'],
    ['Türgriff ß.3mf', 'Tuergriff_ss.3mf'],
    ['Café.3mf', 'Cafe.3mf'],
  ])('%s → %s', (name, stored) => expect(storedName(name)).toBe(stored));

  it('keeps names apart that cannot be written', () => {
    expect(storedName('花.3mf')).toMatch(/^[\w.-]+\.3mf$/);
    expect(storedName('花.3mf')).not.toBe(storedName('木.3mf'));
    expect(storedName(`${'a'.repeat(300)}.3mf`).length).toBeLessThan(100);
  });
});
