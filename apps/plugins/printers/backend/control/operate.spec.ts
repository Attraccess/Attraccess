import { Readable } from 'node:stream';
import type { Capability } from '../drivers/contract';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import { PRINTERS_AUDIT_DOMAIN } from '../audit';
import { MANAGE_PRINTERS } from '../permissions';
import { PrinterFailure } from './failure';
import type { Operation } from './operations';

const MEMBER = 7;
const OTHER = 8;
const ADMIN = 1;
const HOME: Operation = { type: 'home' };

const spool = (slot: number, color: string, active = false) => ({
  slot,
  name: `Gate ${slot}`,
  type: 'PLA',
  color,
  loaded: true,
  active,
});

describe('filament and movement for people', () => {
  let rig: PrinterRig;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    rig.host.managers.add(ADMIN);
    ({ id, device } = await rig.addPrinter());
    device.report({
      materials: [spool(0, '#ffffff'), spool(1, '#000000')],
      capabilities: new Set<Capability>([
        ...device.snapshot.capabilities,
        'load',
        'slot-settings',
        'move',
        'bed-heat',
        'materials',
        'start',
        'upload',
      ]),
    });
    rig.startSession(MEMBER);
  });
  afterEach(() => rig.stop());

  const operate = async (who: Parameters<typeof rig.control.operate>[0], operation: Operation = HOME) =>
    rig.control.operate(who, await rig.admin.require(id), operation).catch((error: unknown) => {
      if (error instanceof PrinterFailure) return error.code;
      throw error;
    });

  it('needs what pausing needs', async () => {
    expect(await operate(actor(OTHER))).toBe('no_session');
    expect(await operate(actor(MEMBER))).toBe('done');
    // Managers need no session on the web, but at a reader.
    expect(await operate(actor(ADMIN))).toBe('done');
    expect(await operate({ ...actor(ADMIN), viaReader: true })).toBe('no_session');
    expect(await operate({ ...actor(MEMBER), viaReader: true })).toBe('done');
    await rig.admin.settings(actor(ADMIN), id, { membersControl: false });
    expect(await operate(actor(MEMBER))).toBe('not_allowed');
    expect(device.commands).toHaveLength(3);
  });

  it('keeps to the scope of an API token', async () => {
    jest
      .spyOn(rig.context.resourceAccess, 'hasPermission')
      .mockImplementation(async (who) =>
        typeof who === 'number' ? true : new Set(who.effectivePermissions).has(MANAGE_PRINTERS),
      );
    const token = (scope: string[]) => ({ ...actor(ADMIN), apiTokenId: 3, effectivePermissions: new Set(scope) });
    expect(await operate(token([]))).toBe('no_session');
    expect(await operate(token([MANAGE_PRINTERS]))).toBe('done');
  });

  it('leaves a paused print on a shared machine to its owner', async () => {
    device.printing('a.gcode');
    await rig.settle(id);
    rig.startSession(OTHER);
    device.report({ state: 'paused' });
    await rig.settle(id);
    const heat: Operation = { type: 'temperature', heater: 'bed', celsius: 60 };
    expect(await operate(actor(OTHER), heat)).toBe('not_allowed');
    expect(await operate(actor(ADMIN), heat)).toBe('done');
  });

  it('checks the printer again, whatever the page showed', async () => {
    expect(await operate(actor(MEMBER), { type: 'load', slot: 9 })).toBe('slot_missing');
    device.report({ controllable: false });
    expect(await operate(actor(MEMBER))).toBe('status_only');
    device.cutOff();
    expect(await operate(actor(MEMBER))).toBe('offline');
    expect(device.commands).toEqual([]);
  });

  it('does nothing while a print is about to start', async () => {
    const pendingStart = { userId: MEMBER, usageId: 107, fileName: 'a', fileMg: null, at: rig.now.toISOString() };
    await rig.store.tables.printers.update({ id }, { pendingStart });
    expect(await operate(actor(MEMBER))).toBe('busy');
  });

  it('sends a double press once', async () => {
    const results = await Promise.all([operate(actor(MEMBER)), operate(actor(MEMBER))]);
    expect(results.sort()).toEqual(['busy', 'done']);
    expect(device.commands).toEqual([HOME]);
    expect(await operate(actor(MEMBER))).toBe('done');
  });

  it('lets "off" wait for what is on its way, so that it does not get lost', async () => {
    const connection = rig.connections.connection(id);
    if (!connection) throw new Error('no connection');
    const order: string[] = [];
    let answer: () => void = () => undefined;
    jest.spyOn(connection, 'execute').mockImplementation(async (command) => {
      order.push(command.type === 'temperature' ? `heat ${command.celsius}` : command.type);
      if (command.type === 'home') await new Promise<void>((resolve) => (answer = resolve));
      return { outcome: 'confirmed' };
    });
    const home = operate(actor(MEMBER));
    while (!order.length) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await operate(actor(MEMBER), { type: 'temperature', heater: 'bed', celsius: 60 })).toBe('busy');
    const off = operate(actor(MEMBER), { type: 'temperature', heater: 'bed', celsius: 0 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(order).toEqual(['home']);
    answer();
    expect(await Promise.all([home, off])).toEqual(['done', 'done']);
    expect(order).toEqual(['home', 'heat 0']);
  });

  it('sees a start that was reserved after the page was drawn', async () => {
    const known = await rig.admin.require(id);
    const pendingStart = { userId: MEMBER, usageId: 107, fileName: 'a', fileMg: null, at: rig.now.toISOString() };
    await rig.store.tables.printers.update({ id }, { pendingStart });
    await expect(rig.control.operate(actor(MEMBER), known, HOME)).rejects.toMatchObject({ code: 'busy' });
  });

  it('does not go on with a paused print while its filament is changed', async () => {
    device.printing('a.gcode');
    await rig.settle(id);
    device.report({
      state: 'paused',
      capabilities: new Set<Capability>([...device.snapshot.capabilities, 'pause']),
      filament: { operation: { step: 'loading', slot: 1 }, changers: [], problem: null },
    });
    const resume = async () => rig.control.command(actor(MEMBER), await rig.admin.require(id), 'resume');
    await expect(resume()).rejects.toMatchObject({ code: 'filament_running' });
    device.report({ filament: { operation: null, changers: [], problem: null } });
    await resume();
    expect(device.commands).toEqual([{ type: 'resume' }]);
  });

  it('writes down what the printer never answered, as it may have done it', async () => {
    rig.audit.record.mockClear();
    device.result = { outcome: 'unconfirmed' };
    expect(await operate(actor(MEMBER))).toBe('unconfirmed');
    expect(rig.audit.record).toHaveBeenCalledTimes(1);
    expect(rig.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'printers.homed', details: expect.objectContaining({ unconfirmed: true }) }),
    );
  });

  it.each([
    [{ outcome: 'sent' }, 'sent'],
    [{ outcome: 'rejected', reason: 'x' }, 'rejected'],
    [{ outcome: 'rejected', reason: 'not_done' }, 'not_done'],
    [{ outcome: 'unconfirmed' }, 'unconfirmed'],
    [{ outcome: 'unreachable' }, 'offline'],
  ] as const)('passes on what the printer answers: %j', async (result, expected) => {
    device.result = result;
    expect(await operate(actor(MEMBER), { type: 'load', slot: 1 })).toBe(expected);
  });

  it('writes one entry per command to the audit log, and none for a refused one', async () => {
    rig.audit.record.mockClear();
    await operate(actor(MEMBER), { type: 'slot', slot: 1, material: 'PETG', color: '#0a2989' });
    await operate(actor(MEMBER), { type: 'load', slot: 9 });
    expect(rig.audit.record).toHaveBeenCalledTimes(1);
    const [entry] = rig.audit.record.mock.calls[0] as unknown as [{ action: string; details: Record<string, unknown> }];
    expect(entry).toMatchObject({
      action: 'printers.slot_changed',
      details: { slot: 1, material: 'PETG', color: '#0a2989' },
    });
    // The audit service drops an event with a detail that is not declared.
    const declared = PRINTERS_AUDIT_DOMAIN.actions.find(({ action }) => action === entry.action);
    expect(Object.keys(declared?.details ?? {})).toEqual(expect.arrayContaining(Object.keys(entry.details)));
  });

  describe('starting a print on a printer with a changer', () => {
    const start = async (materialMapping?: number[]) => {
      const printer = await rig.admin.require(id);
      const gcode = '; filament used [g] = 1\n; filament_type = PLA\n; filament_colour = #000000\n';
      const file = await rig.files.save(printer, MEMBER, 'a.gcode', Readable.from([Buffer.from(gcode)]));
      return rig.control
        .start(actor(MEMBER), printer, { fileId: file.id, bedConfirmed: true, materialMapping })
        .catch((error: PrinterFailure) => error.code);
    };

    it.each([
      ['the clear match', undefined, [1]],
      ['the chosen slot', [0], [0]],
    ])('takes %s', async (_what, chosen, materialMapping) => {
      await start(chosen);
      expect(device.commands.at(-1)).toMatchObject({ type: 'start', materialMapping });
    });

    it('says that the changer did not take the slots, and frees the printer', async () => {
      device.result = { outcome: 'refused', reason: 'mapping_failed' };
      expect(await start([0])).toBe('mapping_failed');
      expect((await rig.admin.require(id)).pendingStart).toBeNull();
    });

    it('waits while a command for filament or movement is on its way', async () => {
      const connection = rig.connections.connection(id);
      if (!connection) throw new Error('no connection');
      let answer: () => void = () => undefined;
      let isSent = false;
      jest.spyOn(connection, 'execute').mockImplementationOnce(async () => {
        isSent = true;
        await new Promise<void>((resolve) => (answer = resolve));
        return { outcome: 'confirmed' };
      });
      const home = operate(actor(MEMBER));
      while (!isSent) await new Promise((resolve) => setTimeout(resolve, 5));
      expect(await start([0])).toBe('busy');
      answer();
      await home;
      expect(device.uploads).toEqual([]);
    });

    it('waits until a change of filament is over', async () => {
      device.report({ filament: { operation: { step: 'loading', slot: 1 }, changers: [], problem: null } });
      expect(await start([0])).toBe('filament_running');
      expect(device.uploads).toEqual([]);
    });
  });
});
