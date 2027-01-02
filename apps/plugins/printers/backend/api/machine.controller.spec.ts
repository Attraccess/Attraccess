// Who may use which route: the real controller over the real services. Every refusal is told apart by its code, so a
// check that is gone shows up here.
import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { PluginResourceVisibleInterceptor, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Readable } from 'node:stream';
import { PrinterAudit } from '../audit';
import { PrinterFailure } from '../control/failure';
import type { FakePrinterDevice } from '../testing/fake-brand.test-utils';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import { PrinterMachineController } from './machine.controller';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GCODE = `; filament used [g] = 12.5\n; thumbnail begin 9x9 9\n; ${PNG.toString('base64')}\n; thumbnail end\n`;
const MANAGER = 1;
const MEMBER = 7;
const OTHER = 8;
/** May start the machine but has no session. */
const INTRODUCED = 9;
const MAINTAINER = 10;

describe('the routes for members', () => {
  let rig: PrinterRig;
  let controller: PrinterMachineController;
  let id: number;
  let device: FakePrinterDevice;
  let response: { setHeader: jest.Mock; json: jest.Mock };

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    controller = new PrinterMachineController(
      rig.queries,
      rig.control,
      rig.files,
      rig.camera,
      rig.connections,
      new PrinterAudit(rig.context),
    );
    rig.host.managers.add(MANAGER);
    rig.host.maintainers.set(MAINTAINER, new Set([1]));
    rig.host.starters.set(1, new Set([INTRODUCED]));
    ({ id, device } = await rig.addPrinter());
    device.report({});
    device.report({ capabilities: new Set([...device.snapshot.capabilities, 'move']) });
    device.image = PNG;
    response = { setHeader: jest.fn(), json: jest.fn() };
    rig.audit.record.mockClear();
  });
  afterEach(() => rig.stop());

  const request = (userId: number, body = GCODE) =>
    Object.assign(Readable.from([Buffer.from(body)]), { user: actor(userId) }) as unknown as AuthenticatedRequest;
  const store = async (userId: number) =>
    (await rig.files.save(await rig.admin.require(id), userId, 'cube.gcode', Readable.from([Buffer.from(GCODE)]))).id;
  /** What a refusal says; `allowed` when there was none. */
  const outcome = (work: Promise<unknown>) =>
    work.then(
      () => 'allowed',
      (error: unknown) => (error instanceof PrinterFailure ? error.code : String(error)),
    );
  const settings = (patch: object) => rig.admin.settings(actor(MANAGER), id, patch);

  const routes = {
    camera: (user: number) => controller.picture(id, request(user), response),
    command: (user: number) => controller.command(id, { action: 'light', on: true }, request(user)),
    operate: (user: number) => controller.operate(id, { action: 'home' }, request(user)),
    start: (user: number, fileId: number) => controller.start(id, { fileId, bedConfirmed: true }, request(user)),
    files: (user: number) => controller.listFiles(id, request(user)),
    upload: (user: number) => controller.upload(id, 'cube.gcode', request(user)),
    preview: (user: number, fileId: number) => controller.preview(id, fileId, 1, request(user), response),
    remove: (user: number, fileId: number) => controller.removeFile(id, fileId, request(user)),
    prints: (user: number) => controller.prints(id, {}, request(user)),
    printUsers: (user: number) => controller.printUsers(id, request(user)),
  };
  type Route = keyof typeof routes;
  const ROUTES = Object.keys(routes) as Route[];
  const call = async (route: Route, user: number, fileId: number) => outcome(routes[route](user, fileId));

  it.each(ROUTES)('%s: there is no printer for people who may not see the machine', async (route) => {
    const fileId = await store(MEMBER);
    // Neither a session nor an own file opens a machine that is hidden from the person.
    rig.startSession(MEMBER);
    rig.host.hidden.add(1);
    await expect(call(route, MEMBER, fileId)).resolves.toBe('no_printer');
    expect(device.commands).toEqual([]);
    expect(device.uploads).toEqual([]);
    await expect(rig.files.list(await rig.admin.require(id), null)).resolves.toHaveLength(1);
  });

  it.each(ROUTES)('%s: there is no printer for members while it has no machine', async (route) => {
    const fileId = await store(MEMBER);
    await settings({ resourceId: null });
    await expect(call(route, MEMBER, fileId)).resolves.toBe('no_printer');
  });

  it.each<[Route, string]>([
    ['camera', 'no_session'],
    ['command', 'no_session'],
    ['operate', 'no_session'],
    ['start', 'no_session'],
    ['files', 'allowed'],
    ['upload', 'not_allowed'],
    ['preview', 'allowed'],
    ['remove', 'allowed'],
    ['prints', 'no_printer'],
    ['printUsers', 'no_printer'],
  ])('%s for a member without a session: %s', async (route, expected) => {
    // Somebody else's session changes nothing.
    rig.startSession(OTHER);
    await expect(call(route, MEMBER, await store(MEMBER))).resolves.toBe(expected);
    if (expected === 'no_session') expect([...device.commands, ...device.uploads]).toEqual([]);
  });

  it('lets people upload at home who may start the machine', async () => {
    await expect(call('upload', INTRODUCED, 0)).resolves.toBe('allowed');
    await settings({ membersUpload: false });
    await expect(call('upload', INTRODUCED, 0)).resolves.toBe('not_allowed');
  });

  it.each<[Route, string]>([
    ['camera', 'membersCamera'],
    ['command', 'membersControl'],
    ['operate', 'membersControl'],
    ['start', 'membersUpload'],
    ['upload', 'membersUpload'],
  ])('%s for a member with a session depends on the setting %s', async (route, setting) => {
    const fileId = await store(MEMBER);
    rig.startSession(MEMBER);
    await expect(call(route, MEMBER, fileId)).resolves.toBe('allowed');
    device.report({ state: 'idle' });
    await settings({ [setting]: false });
    const [commands, uploads] = [device.commands.length, device.uploads.length];
    await expect(call(route, MEMBER, fileId)).resolves.toBe('not_allowed');
    expect([device.commands.length, device.uploads.length]).toEqual([commands, uploads]);
  });

  it.each<Route>(['start', 'preview', 'remove'])('%s: the file of another person does not exist', async (route) => {
    const fileId = await store(OTHER);
    rig.startSession(MEMBER);
    await expect(call(route, MEMBER, fileId)).resolves.toBe('file_missing');
    expect(device.uploads).toEqual([]);
    await expect(rig.files.list(await rig.admin.require(id), OTHER)).resolves.toHaveLength(1);
  });

  it('lists only the own files, without saying whose they are', async () => {
    const own = await store(MEMBER);
    await store(OTHER);
    const files = await routes.files(MEMBER);
    expect(files).toEqual([expect.objectContaining({ id: own, name: 'cube.gcode', uploader: null })]);
    expect(files[0]).not.toHaveProperty('userId');
  });

  it.each<Route>(['prints', 'printUsers'])('%s is for managers only, not for members with a session', async (route) => {
    rig.startSession(MEMBER);
    rig.host.maintainers.set(MEMBER, new Set([2]));
    await expect(call(route, MEMBER, 0)).resolves.toBe('no_printer');
  });

  it.each(ROUTES)('%s: whoever looks after the machine may do it', async (route) => {
    const fileId = await store(OTHER);
    // Not even managers start a print without a session of their own.
    if (route === 'start') {
      await expect(call(route, MAINTAINER, fileId)).resolves.toBe('no_session');
      rig.startSession(MAINTAINER);
    }
    await expect(call(route, MAINTAINER, fileId)).resolves.toBe('allowed');
  });

  it('tells managers who uploaded a file, as far as they may know', async () => {
    await store(OTHER);
    await expect(routes.files(MANAGER)).resolves.toEqual([
      expect.objectContaining({ uploader: { id: OTHER, username: 'user8' } }),
    ]);
    rig.host.noAttribution.add(MANAGER);
    const files = await routes.files(MANAGER);
    expect(files).toEqual([expect.objectContaining({ uploader: null })]);
    expect(files[0]).not.toHaveProperty('userId');
  });

  it('names the people of the history only to managers who may know them', async () => {
    await rig.store.tables.prints.insert({
      printerId: id,
      userId: OTHER,
      fileName: 'a.gcode',
      state: 'finished',
      result: 'finished',
      startedAt: rig.now,
    });
    await expect(routes.printUsers(MANAGER)).resolves.toEqual([{ id: OTHER, name: 'user8' }]);
    rig.host.noAttribution.add(MANAGER);
    await expect(routes.printUsers(MANAGER)).resolves.toEqual([]);
  });

  it('says how a start went', async () => {
    const fileId = await store(MEMBER);
    rig.startSession(MEMBER);
    await expect(routes.start(MEMBER, fileId)).resolves.toEqual({ result: 'started' });
    expect(device.uploads).toEqual(['cube.gcode']);
  });

  it('hands out pictures that are not stored and not guessed at', async () => {
    const fileId = await store(MEMBER);
    rig.startSession(MEMBER);
    expect((await routes.camera(MEMBER)).options.type).toBe('image/png');
    expect(response.setHeader.mock.calls).toEqual([
      ['Cache-Control', 'no-store'],
      ['X-Content-Type-Options', 'nosniff'],
    ]);
    expect((await routes.preview(MEMBER, fileId)).options.type).toBe('image/png');
    rig.passes(5);
    device.image = null;
    await expect(routes.camera(MEMBER)).rejects.toThrow('No camera picture');
    await expect(controller.preview(id, fileId, 2, request(MEMBER), response)).rejects.toThrow('No preview');
  });

  it('records uploads and deletions with the machine', async () => {
    const { id: fileId } = await routes.upload(MANAGER);
    await routes.remove(MANAGER, fileId);
    const details = { printerName: 'printer.local', fileName: 'cube.gcode', resourceId: 1 };
    expect(rig.audit.record.mock.calls).toEqual([
      [expect.objectContaining({ action: 'printers.uploaded', details })],
      [expect.objectContaining({ action: 'printers.file_deleted', details })],
    ]);
  });

  it('records the deletion for every printer the file goes from', async () => {
    const other = await rig.addPrinter('second.local', 2);
    const fileId = await store(MANAGER);
    const file = await rig.store.tables.files.get(fileId);
    await rig.files.setPrinters(file as NonNullable<typeof file>, [id, other.id]);
    await expect(controller.listFiles(other.id, request(MANAGER))).resolves.toEqual([
      expect.objectContaining({ elsewhere: 'deleted' }),
    ]);
    rig.audit.record.mockClear();
    await controller.removeFile(other.id, fileId, request(MANAGER));
    const recorded = (printerName: string, resourceId: number) => [
      expect.objectContaining({
        action: 'printers.file_deleted',
        details: { printerName, fileName: 'cube.gcode', resourceId },
      }),
    ];
    expect(rig.audit.record.mock.calls).toEqual([recorded('second.local', 2), recorded('printer.local', 1)]);
  });

  it('takes a file of another person only from the printer whose resource the caller looks after', async () => {
    const other = await rig.addPrinter('second.local', 2);
    const caretaker = 9;
    rig.host.maintainers.set(caretaker, new Set([2]));
    const fileId = await store(MEMBER);
    const file = await rig.store.tables.files.get(fileId);
    await rig.files.setPrinters(file as NonNullable<typeof file>, [id, other.id]);
    await expect(controller.listFiles(other.id, request(caretaker))).resolves.toEqual([
      expect.objectContaining({ id: fileId, elsewhere: 'kept' }),
    ]);
    rig.audit.record.mockClear();
    await controller.removeFile(other.id, fileId, request(caretaker));
    await expect(rig.files.printersOf(fileId)).resolves.toEqual([id]);
    expect(rig.audit.record).toHaveBeenCalledTimes(1);
    await expect(controller.listFiles(other.id, request(caretaker))).resolves.toEqual([]);
  });

  it('lists the other files when one holds what no parser gives today', async () => {
    device.report({
      materials: [0, 1].map((slot) => ({ slot, name: `Slot ${slot}`, type: 'PLA', color: null, loaded: slot === 0 })),
    });
    const plate = (filaments: unknown) => [
      { plate: 1, grams: null, durationSeconds: null, hasPreview: false, nozzle: 0.4, filaments },
    ];
    const odd = [{}, plate(null), plate([null]), plate([{ index: 4_294_967_296 }]), plate([{ index: 0, type: 5 }])];
    for (const plates of odd) {
      const file = await rig.store.tables.files.insert({
        printerId: id,
        userId: MEMBER,
        name: 'odd.gcode',
        storedName: crypto.randomUUID(),
        sizeBytes: 1,
        plates: plates as never,
      });
      await rig.store.tables.filePrinters.insert({ fileId: file.id, printerId: id });
    }
    await store(MEMBER);
    const files = await routes.files(MEMBER);
    expect(files).toHaveLength(odd.length + 1);
    expect(files.map((file) => file.plates[0]?.suggestedMapping ?? null)).toEqual([[0], ...odd.map(() => null)]);
  });

  it('shows the printers of visible machines only', async () => {
    await rig.addPrinter('two.local', 2);
    const shown = async (ids?: string) =>
      (await controller.overview(request(MEMBER), ids)).map((entry) => entry.resourceId);
    await expect(shown()).resolves.toEqual([1, 2]);
    await expect(shown('2,x,99')).resolves.toEqual([2]);
    rig.host.hidden.add(2);
    await expect(shown()).resolves.toEqual([1]);
    await expect(shown('2')).resolves.toEqual([]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, controller.ofResource)).toEqual([
      PluginResourceVisibleInterceptor,
    ]);
  });

  it('shows members without a session only the progress, and that a start is under way', async () => {
    device.printing('secret.gcode', { progress: 30 });
    await rig.settle(id);
    const view = async (user: number) => {
      await controller.ofResource(1, request(user), response);
      return response.json.mock.lastCall?.[0];
    };
    await expect(view(MEMBER)).resolves.toMatchObject({ progress: 30, fileName: null, materials: [], starting: null });
    rig.startSession(MEMBER);
    await expect(view(MEMBER)).resolves.toMatchObject({ progress: 30, fileName: 'secret.gcode' });
    const pendingStart = { userId: MEMBER, usageId: null, fileName: 'a', fileMg: null, at: rig.now.toISOString() };
    await rig.store.tables.printers.update({ id }, { pendingStart });
    await expect(view(MEMBER)).resolves.toMatchObject({ starting: 'sending' });
    rig.passes(3 * 60);
    await expect(view(MEMBER)).resolves.toMatchObject({ starting: null });
    await controller.ofResource(2, request(MEMBER), response);
    expect(response.json.mock.lastCall).toEqual([null]);
  });
});
