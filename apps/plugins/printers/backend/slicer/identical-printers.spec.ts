// A result also counts on a printer that is set up the same: for whom, and how the file stands there.
import { type PrinterFailure } from '../control/failure';
import { actor } from '../testing/rig.test-utils';
import { builtin, request, SETUP, SlicingRig } from '../testing/slicing-rig.test-utils';
import type { FileRow, PrinterRow } from '../storage';

const TWO_MATERIALS = { ...SETUP, materials: [...SETUP.materials, { name: 'PETG', profile: builtin('petg') }] };
const spool = (slot: number, color: string) => ({ slot, name: `Slot ${slot}`, type: 'PLA', color, loaded: true });

/** Looks after the resource of the second printer, and nothing else. */
const CARETAKER = 5;

describe('identical printers', () => {
  let slicing: SlicingRig;
  let first: number;
  let second: PrinterRow;
  beforeEach(async () => {
    slicing = await new SlicingRig().start();
    first = slicing.printerId;
    await slicing.setUp(TWO_MATERIALS);
    const { id, device } = await slicing.rig.addPrinter('second.local', 2);
    device.report({});
    slicing.rig.host.starters.set(2, new Set([2, 3]));
    slicing.rig.host.maintainers.set(CARETAKER, new Set([2]));
    second = (await slicing.rig.store.get(id)) as PrinterRow;
    await slicing.rig.slicerProfiles.save(second, { setup: TWO_MATERIALS });
  });
  afterEach(() => slicing.stop());

  const whoseFiles = async (id: number) => {
    const rights = await slicing.rig.control.rightsOf(actor(id), second);
    return slicing.rig.control.whose(actor(id), rights);
  };
  const listed = async (id: number) =>
    (await slicing.rig.files.list(second, await whoseFiles(id))).map(({ file }) => file.id);
  const codeOf = (work: Promise<unknown>) =>
    work.then(
      () => null,
      (failure: PrinterFailure) => failure.code,
    );

  it('show whoever looks after one of them no file that was only ever used on the other', async () => {
    const theirs = await slicing.createProject();
    await slicing.slice(theirs.id);
    const { id } = await slicing.result(theirs.id);
    await expect(listed(2)).resolves.toEqual([id]);
    await expect(listed(1)).resolves.toEqual([id]);
    await expect(listed(CARETAKER)).resolves.toEqual([]);
    const get = async (who: number) => slicing.rig.files.get(second, id, await whoseFiles(who));
    await expect(codeOf(get(CARETAKER))).resolves.toBe('file_missing');
    slicing.rig.startSession(CARETAKER, 2);
    const start = slicing.rig.control.start(actor(CARETAKER), second, { fileId: id, bedConfirmed: true });
    await expect(codeOf(start)).resolves.toBe('file_missing');
    // What was sliced for their own printer they do see.
    await slicing.controller.slice(second.id, theirs.id, {}, request(2));
    await slicing.finish(theirs.id, second.id);
    await expect(listed(CARETAKER)).resolves.toEqual([(await slicing.result(theirs.id, second.id)).id]);
  });

  it('show whoever looks after one of them what they sliced themselves for the other', async () => {
    slicing.rig.host.starters.set(1, new Set([CARETAKER]));
    const own = await slicing.createProject(CARETAKER);
    await slicing.slice(own.id, CARETAKER);
    await expect(listed(CARETAKER)).resolves.toEqual([(await slicing.result(own.id)).id]);
  });

  it('show the file the way the result was made that can be started there', async () => {
    const file = await slicing.createProject();
    const view = await slicing.controller.one(first, file.id, request(2));
    const objects = [{ ...view.objects[0], x: 77 }];
    const choices = { ...view.choices, material: 'PETG' };
    await slicing.controller.update(first, file.id, { objects, choices }, request(2));
    await slicing.slice(file.id);
    const there = await slicing.controller.one(second.id, file.id, request(2));
    expect(there).toMatchObject({ isNew: true, choices: { material: 'PETG' } });
    expect(there.objects[0].x).toBe(77);
    // Once the result no longer counts, the printer starts with its own choices again.
    await slicing.controller.update(first, file.id, { choices: { ...choices, quality: 'fine' } }, request(2));
    const later = await slicing.controller.one(second.id, file.id, request(2));
    expect(later.choices.material).toBeNull();
  });

  it('count a print on either of them as use of the file, so that it is not deleted as unused', async () => {
    const file = await slicing.createProject();
    await slicing.slice(file.id);
    const { id } = await slicing.result(file.id);
    slicing.rig.passes(60 * 86_400);
    slicing.rig.startSession(2, 2);
    await slicing.rig.control.start(actor(2), second, { fileId: id, bedConfirmed: true });
    slicing.rig.passes(60 * 86_400);
    await slicing.rig.slicingData.sweep();
    await expect(slicing.rig.sliceProjects.get(file.id, 2)).resolves.toMatchObject({ id: file.id });
  });

  it('do not start a result on a printer that was set up anew while the file travelled', async () => {
    const file = await slicing.createProject();
    await slicing.slice(file.id);
    const { id } = await slicing.result(file.id);
    slicing.rig.startSession(2, 2);
    const device = slicing.rig.brand.device('second.local');
    const connection = slicing.rig.connections.connection(second.id);
    if (!connection) throw new Error('no connection');
    jest.spyOn(connection, 'uploadFile').mockImplementation(async () => {
      await slicing.rig.slicerProfiles.save(second, { setup: { ...TWO_MATERIALS, plateType: 'High Temp Plate' } });
      return '/files/cube.gcode';
    });
    const start = slicing.rig.control.start(actor(2), second, { fileId: id, bedConfirmed: true });
    await expect(codeOf(start)).resolves.toBe('file_outdated');
    expect(device.commands).toEqual([]);
  });
});

describe('a printer with other spools', () => {
  it('shows the objects in the slots that hold what the result is printed with', async () => {
    const slicing = await new SlicingRig({ driver: 'bambu' }).start();
    try {
      const { id, device } = await slicing.rig.addPrinter('second.local', 2);
      slicing.rig.host.starters.set(2, new Set([2]));
      const other = (await slicing.rig.store.get(id)) as PrinterRow;
      await slicing.rig.slicerProfiles.save(other, { setup: SETUP });
      const file = await slicing.createProject();
      const own = await slicing.controller.one(slicing.printerId, file.id, request(2));
      await slicing.controller.update(
        slicing.printerId,
        file.id,
        { objects: [{ ...own.objects[0], slot: 1 }] },
        request(2),
      );
      device.report({ materials: [spool(0, '#FFFFFF'), spool(3, '#FF0000')] });
      const setup = (await slicing.rig.readiness.setupOf(other)).hash;
      const project = await slicing.rig.sliceProjects.get(file.id, 2);
      const { inputOf } = await import('./plates');
      const [plate] = await slicing.rig.slicePlates.of(file.id);
      const { limits } = await slicing.rig.readiness.setupOf(await slicing.printer());
      await slicing.rig.store.tables.files.insert({
        printerId: slicing.printerId,
        userId: 2,
        name: 'cube.3mf',
        storedName: crypto.randomUUID(),
        sizeBytes: 1,
        projectId: file.id,
        input: inputOf(project, plate, limits),
        setup,
        slotMapping: [1],
        plates: [{ plate: 1, filaments: [{ index: 0, type: 'PLA', color: '#FF0000', grams: 1 }] }],
      } as unknown as FileRow);
      const there = await slicing.controller.one(id, file.id, request(2));
      expect(there.objects[0].slot).toBe(3);
    } finally {
      await slicing.stop();
    }
  });
});
