import { actor, PrinterRig } from '../testing/rig.test-utils';
import { parsePrintQuery } from './machine.controller';

describe('the print history', () => {
  let rig: PrinterRig;
  beforeEach(async () => {
    rig = await new PrinterRig().start();
  });
  afterEach(() => rig.stop());

  it('searches, sorts and names people only for those who may see them', async () => {
    const { id, device } = await rig.addPrinter();
    device.metadata = { grams: 10 };
    device.report({});
    const run = async (fileName: string, userId: number | null) => {
      if (userId !== null) rig.startSession(userId);
      device.printing(fileName);
      await rig.settle(id);
      rig.passes(60);
      device.report({ state: 'finished', progress: 100 });
      await rig.settle(id);
      rig.endSessions();
      device.report({ state: 'idle', job: null, progress: null });
      await rig.settle(id);
      rig.passes(600);
    };
    await run('Cube.gcode', 7);
    await run('vase.gcode', 8);
    await run('bracket.gcode', null);
    const printer = await rig.admin.require(id);
    const query = (patch: Record<string, string> = {}) =>
      rig.queries.prints(actor(1) as never, printer, parsePrintQuery(patch));

    await expect(query({ search: 'cube' })).resolves.toMatchObject({ total: 1, items: [{ userName: 'user7' }] });
    await expect(query({ limit: '1', page: '2', sortDirection: 'asc' })).resolves.toMatchObject({
      total: 3,
      items: [{ fileName: 'vase.gcode', result: 'finished', grams: 10 }],
    });
    await expect(query({ userId: 'none' })).resolves.toMatchObject({
      total: 1,
      items: [{ userName: null, hasUser: false }],
    });
    await expect(query({ userId: '8', result: 'finished', sortBy: 'usedMg' })).resolves.toMatchObject({ total: 1 });
    await expect(rig.queries.printUsers(printer)).resolves.toEqual([
      { id: 7, name: 'user7' },
      { id: 8, name: 'user8' },
    ]);

    rig.host.noAttribution.add(1);
    await expect(query({ userId: '7' })).resolves.toMatchObject({ items: [{ userName: null, hasUser: true }] });
  });
});
