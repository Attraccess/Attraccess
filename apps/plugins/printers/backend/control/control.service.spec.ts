import { sameText } from '../drivers/contract';
import { Readable } from 'node:stream';
import { machineView } from '../api/views';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import { PrinterFailure } from './failure';

const GCODE = '; filament used [g] = 12.5\n; estimated printing time (normal mode) = 1h 2m\nG1 X0\n';
const SESSION_USER = 7;
const OTHER = 8;
const ADMIN = 1;

describe('who may do what with a printer', () => {
  let rig: PrinterRig;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    rig.host.managers.add(ADMIN);
    ({ id, device } = await rig.addPrinter());
    device.report({ materials: [{ slot: 0, name: 'Spool', type: 'PLA', color: null, loaded: true }] });
    rig.startSession(SESSION_USER);
  });
  afterEach(() => rig.stop());

  const printer = () => rig.admin.require(id);
  const upload = async (userId: number, name = 'Würfel.gcode', content = GCODE) =>
    rig.files.save(await printer(), userId, name, Readable.from([Buffer.from(content)]));
  const code = async (work: Promise<unknown>) => {
    const error = await work.then(
      () => null,
      (failure: unknown) => failure,
    );
    return error instanceof PrinterFailure ? error.code : error;
  };
  const view = async (userId: number) =>
    machineView(
      await printer(),
      device.snapshot,
      await rig.control.rightsOf(actor(userId), await printer()),
      await rig.control.openPrint(id),
      rig.now,
    );

  it('lets only the person with the session control the print, and shows others only the progress', async () => {
    device.printing('secret.gcode', { progress: 30, remainingSeconds: 60 });
    await rig.settle(id);
    expect(await code(rig.control.command(actor(OTHER), await printer(), 'pause'))).toBe('no_session');
    expect(await view(OTHER)).toMatchObject({ progress: 30, fileName: null, temperatures: null, materials: [] });
    expect(await view(SESSION_USER)).toMatchObject({ fileName: 'secret.gcode' });
    await rig.control.command(actor(SESSION_USER), await printer(), 'pause');
    expect(device.commands).toEqual([{ type: 'pause' }]);
  });

  it('respects what members are allowed to do on this printer', async () => {
    await rig.admin.settings(actor(ADMIN), id, {
      membersControl: false,
      membersUpload: false,
      membersCamera: false,
    });
    device.printing('a.gcode');
    await rig.settle(id);
    expect(await code(rig.control.command(actor(SESSION_USER), await printer(), 'pause'))).toBe('not_allowed');
    expect(await rig.control.rightsOf(actor(SESSION_USER), await printer())).toMatchObject({
      camera: false,
      upload: false,
      start: false,
    });
    await rig.control.command(actor(ADMIN), await printer(), 'pause');
  });

  it('lets nobody start a print without their own session, managers included', async () => {
    const file = await upload(ADMIN);
    const start = async () => rig.control.start(actor(ADMIN), await printer(), { fileId: file.id, bedConfirmed: true });
    await expect(rig.control.rightsOf(actor(ADMIN), await printer())).resolves.toMatchObject({
      start: false,
      upload: true,
      control: true,
      cancel: true,
    });
    expect(await code(start())).toBe('no_session');
    expect(device.uploads).toEqual([]);

    rig.startSession(ADMIN);
    await start();
    expect(device.commands).toEqual([expect.objectContaining({ type: 'start' })]);
  });

  it('lets a manager without a session only stop things at a reader', async () => {
    const rights = await rig.control.rightsOf({ id: ADMIN, viaReader: true }, await printer());
    expect(rights).toMatchObject({ start: false, control: false, cancel: true });
  });

  it.each([
    ['status_only', { controllable: false }],
    ['offline', { online: false }],
    ['not_printing', { state: 'idle' }],
  ] as const)('refuses to cancel with %s', async (expected, patch) => {
    device.printing('a.gcode');
    device.report(patch);
    expect(await code(rig.control.command(actor(SESSION_USER), await printer(), 'cancel'))).toBe(expected);
    expect(device.commands).toEqual([]);
  });

  it('starts an own file after the bed was confirmed, and the print belongs to the person', async () => {
    const file = await upload(SESSION_USER);
    expect(file).toMatchObject({ name: 'Würfel.gcode', plates: [{ grams: 12.5, durationSeconds: 3720 }] });
    const start = async (bedConfirmed: boolean) =>
      rig.control.start(actor(SESSION_USER), await printer(), { fileId: file.id, bedConfirmed });
    expect(await code(start(false))).toBe('bed_not_confirmed');
    expect(device.uploads).toEqual([]);

    // A second person on a shared machine: the file must still belong to who started it.
    rig.startSession(OTHER);
    await start(true);
    expect(device.commands).toEqual([
      { type: 'start', path: '/files/Würfel.gcode', name: 'Würfel.gcode', plate: 1, materialMapping: [0] },
    ]);
    expect(await code(start(true))).toBe('busy');
    device.printing('Würfel.gcode');
    await rig.settle(id);
    expect(await rig.control.openPrint(id)).toMatchObject({ userId: SESSION_USER, usageId: 107, fileMg: 12_500 });
  });

  it('keeps files private and checks them before anything travels', async () => {
    const file = await upload(SESSION_USER);
    rig.startSession(OTHER);
    expect(await code(rig.files.get(await printer(), file.id, OTHER))).toBe('file_missing');
    expect(await code(rig.control.start(actor(OTHER), await printer(), { fileId: file.id, bedConfirmed: true }))).toBe(
      'file_missing',
    );
    expect(await code(upload(SESSION_USER, 'virus.exe'))).toBe('file_type');
    expect(await code(upload(SESSION_USER, 'empty.gcode', ''))).toBe('file_empty');
    await rig.store.saveSettings({ retentionDays: 365, maxUploadMb: 1 });
    await expect(upload(SESSION_USER, 'big.gcode', 'x'.repeat(2 * 1024 * 1024))).rejects.toMatchObject({
      code: 'file_too_large',
      values: { max: 1 },
    });
    expect(await rig.files.list(await printer(), null)).toHaveLength(1);
  });

  it('asks for a material slot when more than one would fit', async () => {
    device.report({
      materials: [
        { slot: 0, name: 'A', type: 'PLA', color: null, loaded: true },
        { slot: 1, name: 'B', type: 'PLA', color: null, loaded: true },
      ],
    });
    const file = await upload(SESSION_USER, 'a.gcode', '; filament used [g] = 1\n; filament_type = PLA\n');
    const start = async (materialMapping?: number[]) =>
      rig.control.start(actor(SESSION_USER), await printer(), {
        fileId: file.id,
        bedConfirmed: true,
        materialMapping,
      });
    expect(await code(start())).toBe('mapping_needed');
    await start([1]);
    expect(device.commands).toEqual([expect.objectContaining({ materialMapping: [1] })]);
  });

  const spool = (slot: number, color: string) => ({ slot, name: `Slot ${slot}`, type: 'PLA', color, loaded: true });
  const twoColours = async () => {
    const file = await upload(SESSION_USER, 'two.gcode', '; filament used [g] = 1\n');
    await rig.store.tables.files.update(
      { id: file.id },
      {
        plates: [
          {
            ...(file.plates as object[])[0],
            filaments: [
              { index: 0, type: 'PLA', color: '#ffffff', grams: 1 },
              { index: 1, type: 'PLA', color: '#000000', grams: 1 },
            ],
          },
        ],
      },
    );
    return async (materialMapping?: number[]) =>
      rig.control.start(actor(SESSION_USER), await printer(), {
        fileId: file.id,
        bedConfirmed: true,
        materialMapping,
      });
  };

  it('never puts two colours on one spool by itself', async () => {
    device.report({ materials: [spool(0, '#ffffff')] });
    const start = await twoColours();
    expect(await code(start())).toBe('mapping_needed');
    // A person may decide that.
    await start([0, 0]);
  });

  it.each([
    [
      [spool(0, '#ffffff'), spool(1, '#000000'), spool(254, '#000000')],
      [0, 254],
    ],
    [[spool(0, '#ffffff'), spool(254, '#000000')], undefined],
  ])('refuses the external spool beside the AMS before anything is uploaded', async (materials, mapping) => {
    device.report({ materials });
    const start = await twoColours();
    expect(await code(start(mapping))).toBe(mapping ? 'mixed_spools' : 'mapping_needed');
    expect(device.uploads).toEqual([]);
  });

  it('says that Developer Mode is missing when the printer refuses for that', async () => {
    device.printing('a.gcode');
    device.result = { outcome: 'rejected', reason: 'developer_mode_required' };
    expect(await code(rig.control.command(actor(SESSION_USER), await printer(), 'pause'))).toBe(
      'developer_mode_required',
    );
  });

  it('shows nothing an offline printer said last as current', async () => {
    device.printing('a.gcode', {
      progress: 30,
      remainingSeconds: 60,
      layer: 2,
      totalLayers: 9,
      light: true,
      temperatures: { nozzle: 200, nozzleTarget: null, bed: 60, bedTarget: null, chamber: null },
      faults: [{ code: 'x', severity: 'warning', text: sameText('Low') }],
    });
    await rig.settle(id);
    await rig.store.tables.prints.update({ printerId: id }, { usedMg: 5000 });
    expect(await view(SESSION_USER)).toMatchObject({ progress: 30, usedGrams: 5 });
    device.report({ online: false });
    expect(await view(SESSION_USER)).toMatchObject({
      online: false,
      state: 'printing',
      fileName: 'a.gcode',
      progress: null,
      remainingSeconds: null,
      layer: null,
      totalLayers: null,
      temperatures: null,
      light: null,
      usedGrams: null,
      faults: [],
    });
    await expect(rig.queries.overview(actor(SESSION_USER) as never)).resolves.toEqual([
      expect.objectContaining({ online: false, progress: null, remainingSeconds: null }),
    ]);
    const description = await rig.provider.describe(String(id));
    expect(description?.attention).toEqual([]);
  });

  it('tells apart who could start a session on the machine', async () => {
    rig.host.starters.set(1, new Set([OTHER]));
    const rights = async (userId: number) => rig.control.rightsOf(actor(userId), await printer());
    await expect(rights(SESSION_USER)).resolves.toMatchObject({ mayStartSession: true });
    await expect(rights(OTHER)).resolves.toMatchObject({ mayStartSession: true, upload: true });
    await expect(rights(99)).resolves.toMatchObject({ mayStartSession: false, upload: false });
    // Managing printers is no introduction to the machine.
    await expect(rights(ADMIN)).resolves.toMatchObject({ mayStartSession: false, upload: true });
    // With a supervisor the person prepares a file and starts the session, but never prints without one.
    rig.host.supervised.add(1);
    await expect(rights(99)).resolves.toMatchObject({ mayStartSession: true, upload: true, start: false });
  });

  it('writes what was done to the audit log without secrets', async () => {
    device.printing('a.gcode');
    await rig.control.command(actor(SESSION_USER), await printer(), 'cancel');
    expect(rig.audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: expect.stringContaining('cancelled'),
        subject: { type: expect.any(String), id },
      }),
    );
  });

  // The audit service refuses a whole event when a detail key has no value, so the entry would be lost.
  it('records a printer that is on no machine without empty detail keys', async () => {
    const free = await rig.addPrinter('free.local', null);
    free.device.printing('a.gcode');
    await rig.control.command(actor(ADMIN), await rig.admin.require(free.id), 'cancel');
    await rig.admin.settings(actor(ADMIN), free.id, { membersCamera: false });
    const events = (rig.audit.record.mock.calls as unknown as [{ action: string; details: object }][]).map(
      ([event]) => event,
    );
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining(['printers.cancelled', 'printers.changed']),
    );
    for (const event of events) expect(Object.values(event.details)).not.toContain(undefined);
  });
});
