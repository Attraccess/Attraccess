// The slicer page: one file on several printers, sliced files and who may reach what.
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import type { SlicerContext } from '../../shared/slicer/types';
import { actor } from '../testing/rig.test-utils';
import { importedKey } from '../../shared/slicer/types';
import { builtin, onPlates, request, SETUP, SlicingRig, STL } from '../testing/slicing-rig.test-utils';

const user = (id: number) => actor(id) as AuthenticatedUser;

const GCODE = '; printer_model = Prusa MK4S\n; filament used [g] = 2\nG1 X0\n';

describe('the slicer page', () => {
  let slicing: SlicingRig;
  let first: number;
  beforeEach(async () => {
    slicing = await new SlicingRig().start();
    first = slicing.printerId;
  });
  afterEach(() => slicing.stop());

  /** A second printer on the same resource-less rights: 2 and 3 may use it too. */
  const second = async (setup = SETUP) => {
    const { id } = await slicing.rig.addPrinter('second.local', 2);
    slicing.rig.host.starters.set(2, new Set([2, 3]));
    await slicing.rig.slicerProfiles.save((await slicing.rig.store.get(id)) as never, { setup });
    return id;
  };
  const printer = async (id: number) => (await slicing.rig.store.get(id)) as never;
  const states = async (fileId: number, userId = 2) => {
    const entry = (await slicing.library.entries(user(userId), false)).find((item) => item.id === fileId);
    return Object.fromEntries((entry?.printers ?? []).map((item) => [item.printerId, item.state]));
  };
  const slice = async (fileId: number, printerId: number, userId = 2) => {
    await slicing.controller.slice(printerId, fileId, {}, request(userId));
    return slicing.finish(fileId, printerId);
  };

  it('keeps one result per printer, and calls only the changed printer outdated', async () => {
    const other = await second(onPlates('High Temp Plate'));
    const file = await slicing.createProject();
    await slice(file.id, first);
    await slice(file.id, other);
    await expect(states(file.id)).resolves.toEqual({ [first]: 'ready', [other]: 'ready' });

    // Where an object stands belongs to one printer.
    const view = await slicing.controller.one(other, file.id, request(2));
    const objects = [{ ...view.objects[0], x: view.objects[0].x + 5 }];
    await slicing.controller.update(other, file.id, { objects }, request(2));
    await expect(states(file.id)).resolves.toEqual({ [first]: 'ready', [other]: 'outdated' });
    await slicing.controller.update(other, file.id, { objects: view.objects }, request(2));
    await expect(states(file.id)).resolves.toEqual({ [first]: 'ready', [other]: 'ready' });

    // Its size belongs to the file.
    await slicing.controller.update(
      other,
      file.id,
      { objects: [{ ...view.objects[0], scale: [2, 2, 2] as [number, number, number] }] },
      request(2),
    );
    await expect(states(file.id)).resolves.toEqual({ [first]: 'outdated', [other]: 'outdated' });
    const result = await slicing.result(file.id, first);
    await expect(slicing.rig.files.get(await printer(first), result.id, 2)).resolves.toMatchObject({
      outdated: 'model',
    });
  });

  it('reads ready again when a slice failed and the change was undone', async () => {
    const file = await slicing.createProject();
    await slice(file.id, first);
    const before = await slicing.controller.one(first, file.id, request(2));
    const objects = [{ ...before.objects[0], scale: [2, 2, 2] as [number, number, number] }];
    await slicing.controller.update(first, file.id, { objects }, request(2));
    slicing.slicer.fail = { code: 'slicer_failed' };
    await slice(file.id, first);
    await expect(states(file.id)).resolves.toEqual({ [first]: 'failed' });
    await slicing.controller.update(first, file.id, { objects: before.objects }, request(2));
    await expect(states(file.id)).resolves.toEqual({ [first]: 'ready' });
  });

  it('takes no model for a printer whose imported profile was removed', async () => {
    const pla = await slicing.rig.slicerProfiles.import(
      JSON.stringify({ type: 'filament', name: 'Our PLA', filament_type: ['PLA'] }),
    );
    await slicing.setUp({ ...SETUP, filaments: [importedKey(pla.id)] });
    await slicing.rig.slicerProfiles.removeImported(pla.id);
    await expect(slicing.createProject()).rejects.toMatchObject({ code: 'profile_unknown' });
  });

  it('offers the result of an identical printer until that one is set up for the file', async () => {
    const other = await second();
    const file = await slicing.createProject();
    await slice(file.id, first);
    const result = await slicing.result(file.id, first);
    await expect(states(file.id)).resolves.toEqual({ [first]: 'ready', [other]: 'ready' });
    await expect(slicing.rig.files.get(await printer(other), result.id, 2)).resolves.toMatchObject({
      outdated: null,
    });
    const view = await slicing.controller.one(other, file.id, request(2));
    const objects = [{ ...view.objects[0], x: view.objects[0].x + 5 }];
    await slicing.controller.update(other, file.id, { objects }, request(2));
    await expect(slicing.rig.files.get(await printer(other), result.id, 2)).rejects.toMatchObject({
      code: 'file_missing',
    });
    // Who starts it anyway is told that it no longer counts, not that it was never there; somebody else is not.
    const start = async (who: number) => slicing.rig.files.toStart(await printer(other), result.id, who);
    await expect(start(2)).rejects.toMatchObject({ code: 'file_outdated' });
    await expect(start(3)).rejects.toMatchObject({ code: 'file_missing' });
  });

  it('does not offer a result on a printer that is not the same', async () => {
    const other = await second(onPlates('High Temp Plate'));
    const file = await slicing.createProject();
    await slice(file.id, first);
    const result = await slicing.result(file.id, first);
    await expect(slicing.rig.files.get(await printer(other), result.id, 2)).rejects.toMatchObject({
      code: 'file_missing',
    });
  });

  it('is offered to people with a printer to slice for or with files of their own', async () => {
    await expect(slicing.library.overview(user(2))).resolves.toMatchObject({ offered: true, available: true });
    await expect(slicing.library.overview(user(4))).resolves.toMatchObject({ offered: false, printers: [] });
    await slicing.createProject();
    slicing.rig.host.starters.set(1, new Set([3]));
    await expect(slicing.library.overview(user(2))).resolves.toMatchObject({ offered: true, printers: [] });
    await slicing.rig.slicerSettings.save({ url: null });
    await expect(slicing.library.overview(user(2))).resolves.toMatchObject({ offered: false, configured: false });
  });

  it('shows everybody’s files only to managers who ask for them', async () => {
    const file = await slicing.createProject();
    await expect(slicing.library.entries(user(3), true)).resolves.toEqual([]);
    await expect(slicing.library.entries(user(1), false)).resolves.toEqual([]);
    await expect(slicing.library.entries(user(1), true)).resolves.toEqual([
      expect.objectContaining({ id: file.id, userId: 2, owner: 'user2' }),
    ]);
    slicing.rig.host.noAttribution.add(1);
    const [entry] = await slicing.library.entries(user(1), true);
    expect(entry.owner).toBeNull();
    await expect(slicing.controller.api.head(file.id, request(3))).rejects.toMatchObject({ code: 'project_missing' });
    await expect(slicing.controller.api.printers(file.id, request(3))).rejects.toMatchObject({
      code: 'project_missing',
    });
  });

  it('names no printer for a type nobody’s printer takes', async () => {
    await expect(slicing.controller.api.upload('notes.txt', request(2, GCODE))).rejects.toMatchObject({
      code: 'file_type_unknown',
    });
  });

  it('asks for the printers of an uploaded sliced file when more than one could have it', async () => {
    const other = await second();
    const view = await slicing.controller.api.upload('gear.gcode', request(2, GCODE));
    expect(view.printerIds).toEqual([]);
    await expect(slicing.library.entries(user(2), false)).resolves.toEqual([
      expect.objectContaining({ id: view.id, printers: [], unassigned: true }),
    ]);
    expect(view.candidates.map((item) => item.printerId).sort()).toEqual([first, other].sort());
    await slicing.controller.api.setPrinters(view.id, { printerIds: [other] }, request(2));
    await expect(states(view.id)).resolves.toEqual({ [other]: 'ready' });
    await expect(slicing.rig.files.get(await printer(first), view.id, 2)).rejects.toMatchObject({
      code: 'file_missing',
    });
    await expect(slicing.controller.api.sliced(view.id, request(3))).rejects.toMatchObject({ code: 'file_missing' });
    await expect(slicing.controller.api.removeSliced(view.id, request(3))).rejects.toMatchObject({
      code: 'file_missing',
    });
  });

  it('gives the only printer an uploaded sliced file without asking', async () => {
    const view = await slicing.controller.api.upload('gear.gcode', request(2, GCODE));
    expect(view.printerIds).toEqual([first]);
  });

  it('keeps models when a printer is deleted, with what was sliced for the others', async () => {
    const other = await second(onPlates('High Temp Plate'));
    const file = await slicing.createProject();
    await slice(file.id, first);
    await slice(file.id, other);
    await slicing.rig.admin.remove(actor(1), first);
    await expect(states(file.id)).resolves.toEqual({ [other]: 'ready' });
    await expect(slicing.result(file.id, first)).resolves.toBeNull();
  });

  it('deletes a file with everything sliced from it, and records it for each printer it was ready on', async () => {
    const other = await second(onPlates('High Temp Plate'));
    const file = await slicing.createProject();
    await slice(file.id, first);
    await slice(file.id, other);
    await slicing.controller.api.remove(file.id, request(2));
    const recorded = slicing.audit.record.mock.calls.map(([action, who, printerId]) => [action, who.id, printerId]);
    expect(recorded).toEqual([
      ['file_deleted', 2, first],
      ['file_deleted', 2, other],
    ]);
    await expect(slicing.rig.store.tables.files.count({})).resolves.toBe(0);
    await expect(slicing.library.entries(user(2), false)).resolves.toEqual([]);
  });

  it('fails a slice with a clear reason when there is no room for the result', async () => {
    const file = await slicing.createProject();
    await slicing.rig.store.saveSettings({ retentionDays: 90, maxUploadMb: 1 });
    await slicing.rig.store.tables.files.insert({
      printerId: first,
      userId: 2,
      name: 'big.gcode',
      storedName: crypto.randomUUID(),
      sizeBytes: 10 * 1024 * 1024,
      plates: [],
    });
    const job = await slice(file.id, first);
    expect(job).toMatchObject({ state: 'failed', error: { en: expect.any(String) } });
    await expect(slicing.result(file.id, first)).resolves.toBeNull();
  });

  it('opens a file on the printer it was last used on, else on the one the person used last, else on the only one', async () => {
    const chosen = async (fileId: number) => (await slicing.controller.api.head(fileId, request(2))).printerId;
    const { id } = await slicing.controller.api.create('a.stl', undefined, request(2, STL));
    await expect(chosen(id)).resolves.toBe(first);
    const other = await second(onPlates('High Temp Plate'));
    await expect(chosen(id)).resolves.toBeNull();
    slicing.rig.passes(1);
    const used = await slicing.controller.create(other, 'b.stl', request(2, STL));
    await expect(chosen(id)).resolves.toBe(other);
    slicing.rig.passes(1);
    await slicing.controller.one(first, id, request(2));
    await expect(chosen(used.id)).resolves.toBe(other);
    // Whoever manages the printers looks at it on another one: it still opens where its owner left it.
    await slicing.controller.one(first, used.id, request(1));
    await expect(chosen(used.id)).resolves.toBe(other);
  });

  it('puts the objects on a new printer where they stood on the one used last, not changed last', async () => {
    const file = await slicing.createProject();
    const other = await second(onPlates('High Temp Plate'));
    slicing.rig.host.resources.add(3);
    slicing.rig.host.starters.set(3, new Set([2]));
    const third = (await slicing.rig.addPrinter('third.local', 3)).id;
    await slicing.rig.slicerProfiles.save((await slicing.rig.store.get(third)) as never, {
      setup: onPlates('Cool Plate'),
    });
    const place = async (printerId: number, x: number) => {
      slicing.rig.passes(1);
      const view = await slicing.controller.one(printerId, file.id, request(2));
      await slicing.controller.update(printerId, file.id, { objects: [{ ...view.objects[0], x }] }, request(2));
    };
    await place(first, 60);
    await place(other, 90);
    slicing.rig.passes(1);
    await slicing.controller.one(first, file.id, request(2));
    const { objects } = await slicing.controller.one(third, file.id, request(2));
    expect(objects[0].x).toBe(60);
  });

  it('names the printers of a sliced file by their profile, and refuses none over it', async () => {
    const other = await second({
      ...SETUP,
      nozzles: [{ ...SETUP.nozzles[0], machine: builtin('Prusa MK4S') }],
      nozzle: 'Prusa MK4S',
    });
    const view = await slicing.controller.api.upload('gear.gcode', request(2, GCODE));
    expect(view.candidates).toEqual([
      expect.objectContaining({ printerId: first, refusal: null, named: false }),
      expect.objectContaining({ printerId: other, refusal: null, named: true }),
    ]);
  });

  it('keeps a sliced file on printers the person may no longer use, and tells only that there are some', async () => {
    const other = await second();
    const { id } = await slicing.controller.api.upload('gear.gcode', request(2, GCODE));
    await slicing.controller.api.setPrinters(id, { printerIds: [first, other] }, request(2));
    slicing.rig.host.starters.set(2, new Set([3]));
    await expect(slicing.controller.api.sliced(id, request(2))).resolves.toMatchObject({
      printerIds: [first],
      isElsewhere: true,
    });
    await slicing.controller.api.setPrinters(id, { printerIds: [first] }, request(2));
    await expect(slicing.rig.files.printersOf(id)).resolves.toEqual([first, other]);
  });

  it('keeps an uploaded file nobody chose a printer for when the printer it came with is deleted', async () => {
    const other = await second();
    const { id } = await slicing.controller.api.upload('gear.gcode', request(2, GCODE));
    const file = await slicing.rig.store.tables.files.get(id);
    await slicing.rig.admin.remove(actor(1), file?.printerId as number);
    await expect(slicing.library.entries(user(2), false)).resolves.toEqual([
      expect.objectContaining({ id, unassigned: true }),
    ]);
    expect([first, other]).toContain((await slicing.rig.store.tables.files.get(id))?.printerId);
  });

  it('names the printer in what the editor is told', async () => {
    const context: (SlicerContext | null)[] = [];
    await slicing.controller.context(first, request(2), { json: (value) => context.push(value as SlicerContext) });
    expect(context[0]).toMatchObject({ printerId: first });
  });
});
