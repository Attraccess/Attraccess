// A result also counts on a printer that is set up the same: for whom, and how the file stands there.
import { type PrinterFailure } from '../control/failure';
import { actor } from '../testing/rig.test-utils';
import { onPlates, request, SETUP, SlicingRig, STL } from '../testing/slicing-rig.test-utils';
import type { FileRow, PrinterRow } from '../storage';
import { DEFAULT_CHOICES } from '../../shared/slicer/types';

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
    slicing.slicer.filaments.push('petg');
    slicing.slicer.named['petg'] = { filament_type: ['PETG'] };
    await slicing.setUp(SETUP);
    const { id, device } = await slicing.rig.addPrinter('second.local', 2);
    device.report({});
    slicing.rig.host.starters.set(2, new Set([2, 3]));
    slicing.rig.host.maintainers.set(CARETAKER, new Set([2]));
    second = (await slicing.rig.store.get(id)) as PrinterRow;
    await slicing.rig.slicerProfiles.save(second, { setup: SETUP });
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
    const choices = { ...view.choices, filaments: { single: 'petg' } };
    await slicing.controller.update(first, file.id, { objects, choices }, request(2));
    await slicing.slice(file.id);
    const there = await slicing.controller.one(second.id, file.id, request(2));
    expect(there).toMatchObject({ isNew: true, choices: { filaments: { single: 'petg' } } });
    expect(there.objects[0].x).toBe(77);
    // Once the result no longer counts, the printer starts with its own choices again.
    await slicing.controller.update(first, file.id, { choices: { ...choices, quality: 'fine' } }, request(2));
    const later = await slicing.controller.one(second.id, file.id, request(2));
    expect(later.choices.filaments).toEqual({});
  });

  it('show, offer and tell the last slice of one and the same result when there are three', async () => {
    slicing.rig.host.resources.add(3);
    const { id } = await slicing.rig.addPrinter('third.local', 3);
    slicing.rig.host.starters.set(3, new Set([2]));
    const third = (await slicing.rig.store.get(id)) as PrinterRow;
    await slicing.rig.slicerProfiles.save(third, { setup: SETUP });
    const file = await slicing.createProject();
    const place = async (printerId: number, x: number) => {
      const { objects } = await slicing.controller.one(printerId, file.id, request(2));
      await slicing.controller.update(printerId, file.id, { objects: [{ ...objects[0], x }] }, request(2));
    };
    await place(first, 60);
    await place(second.id, 90);
    await slicing.slice(file.id);
    const { input } = await slicing.latest(file.id);
    await slicing.controller.slice(second.id, file.id, {}, request(2));
    await slicing.finish(file.id, second.id);
    // A newer slice whose file is the older one: the newest job is not the one of the newest file.
    await slicing.rig.store.tables.sliceJobs.insert({
      ...(await slicing.latest(file.id)),
      id: undefined,
      input,
    } as never);
    const [offered] = await slicing.rig.files.list(third, 2);
    expect(offered.file.id).toBe((await slicing.result(file.id, second.id)).id);
    const shown = await slicing.controller.one(third.id, file.id, request(2));
    expect(shown.objects[0].x).toBe(90);
    let job: unknown;
    await slicing.controller.job(third.id, file.id, request(2), { json: (body) => (job = body) });
    expect(job).toMatchObject({ fileId: offered.file.id, outdated: false });
  });

  it('ask for the file to be loaded again when the settings one of them lent count no longer', async () => {
    const file = await slicing.createProject();
    const view = await slicing.controller.one(first, file.id, request(2));
    const hot = { ...view.choices, advanced: { nozzle_temperature: 215 } };
    await slicing.controller.update(first, file.id, { choices: hot }, request(2));
    await slicing.slice(file.id);
    await slicing.rig.slicerProfiles.save(second, { membersAdvanced: false });
    const lent = await slicing.controller.one(second.id, file.id, request(2));
    expect(lent.choices.advanced).toEqual({ nozzle_temperature: 215 });
    await slicing.controller.update(first, file.id, { choices: view.choices }, request(2));
    const save = (advanced: Record<string, number>) =>
      slicing.controller.update(
        second.id,
        file.id,
        { choices: { ...lent.choices, filaments: { single: 'petg' }, advanced }, revision: lent.revision },
        request(2),
      );
    await expect(codeOf(save({ nozzle_temperature: 215 }))).resolves.toBe('project_changed');
    // What all printers share is still theirs to leave alone.
    await expect(codeOf(save({ layer_height: 0.1 }))).resolves.toBe('not_allowed');
  });

  it('are named when deleting the result of one takes it from the other', async () => {
    const file = await slicing.createProject();
    await slicing.slice(file.id);
    const result = await slicing.result(file.id);
    const { files } = slicing.rig;
    await expect(files.isElsewhere(result, first, await files.others())).resolves.toBe(true);
    await expect(files.isElsewhere(result, second.id, await files.others())).resolves.toBe(true);
    await slicing.rig.slicerProfiles.save(second, { setup: onPlates('High Temp Plate') });
    await expect(files.isElsewhere(result, first, await files.others())).resolves.toBe(false);
  });

  it('measure models before one is added, not while every other write of the plugin waits', async () => {
    const file = await slicing.createProject();
    await slicing.slice(file.id);
    const { sliceProjects, slicePlates, context } = slicing.rig;
    // As after a restart: nothing is measured yet.
    (slicePlates as unknown as { measured: Map<string, unknown> }).measured.clear();
    let isInside = false;
    const measured: boolean[] = [];
    const heavy = sliceProjects.heavy.bind(sliceProjects);
    jest.spyOn(sliceProjects, 'heavy').mockImplementation((task, ...rest) => {
      if (task === 'extents') measured.push(isInside);
      return heavy(task, ...rest);
    });
    const transaction = context.persistence.transaction.bind(context.persistence);
    jest.spyOn(context.persistence, 'transaction').mockImplementation((work) =>
      transaction(async (scope) => {
        isInside = true;
        return work(scope).finally(() => (isInside = false));
      }),
    );
    await slicing.controller.addModel(second.id, file.id, 'second.stl', request(2, STL));
    expect(measured).toEqual([false]);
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
      await slicing.rig.slicerProfiles.save(second, { setup: onPlates('High Temp Plate') });
      return '/files/cube.gcode';
    });
    const start = slicing.rig.control.start(actor(2), second, { fileId: id, bedConfirmed: true });
    await expect(codeOf(start)).resolves.toBe('file_outdated');
    expect(device.commands).toEqual([]);
  });
});

describe('a printer with other spools', () => {
  it.each([
    ['in the slots that hold what the result is printed with', [1], 3],
    ['without a slot when the result does not print with theirs', [1, 2], null],
  ])('shows the objects %s', async (_name, slotMapping, shown) => {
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
      const { hashes, machine } = await slicing.rig.readiness.setupOf(other);
      const project = await slicing.rig.sliceProjects.get(file.id, 2);
      const { inputOf } = await import('./plates');
      const [plate] = await slicing.rig.slicePlates.of(file.id);
      await slicing.rig.store.tables.files.insert({
        printerId: slicing.printerId,
        userId: 2,
        name: 'cube.3mf',
        storedName: crypto.randomUUID(),
        sizeBytes: 1,
        projectId: file.id,
        input: inputOf(project, plate, machine?.['machine'].limits as never),
        setup: hashes['machine'],
        made: {
          nozzle: 'machine',
          plate: SETUP.plate,
          process: 'standard',
          quality: DEFAULT_CHOICES.quality,
          filaments: ['pla'],
        },
        slotMapping,
        plates: [{ plate: 1, filaments: [{ index: slotMapping.length - 1, type: 'PLA', color: '#FF0000', grams: 1 }] }],
      } as unknown as FileRow);
      const there = await slicing.controller.one(id, file.id, request(2));
      expect(there.objects[0].slot).toBe(shown);
    } finally {
      await slicing.stop();
    }
  });
});
