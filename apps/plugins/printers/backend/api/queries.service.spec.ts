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
    await expect(rig.queries.printUsers(actor(1) as never, printer)).resolves.toEqual([
      { id: 7, name: 'user7' },
      { id: 8, name: 'user8' },
    ]);

    // By person, over all pages; prints of nobody come last in both directions.
    const people = async (sortDirection: string) => {
      const pages = await Promise.all(
        ['1', '2', '3'].map((page) => query({ sortBy: 'person', sortDirection, limit: '1', page })),
      );
      return pages.flatMap((result) => result.items.map((item) => item.userName));
    };
    await expect(people('asc')).resolves.toEqual(['user7', 'user8', null]);
    await expect(people('desc')).resolves.toEqual(['user8', 'user7', null]);

    rig.host.noAttribution.add(1);
    // Not even by asking for the prints of one person after the other.
    await expect(query({ userId: '7' })).resolves.toMatchObject({
      total: 3,
      items: [{ hasUser: false }, { userName: null, hasUser: true }, { userName: null, hasUser: true }],
    });
    await expect(query({ userId: 'none' })).resolves.toMatchObject({ total: 1 });
    await expect(rig.queries.printUsers(actor(1) as never, printer)).resolves.toEqual([]);
  });

  it('says what the printer does with a running print', async () => {
    const { id, device } = await rig.addPrinter();
    device.report({});
    device.printing('cube.gcode');
    await rig.settle(id);
    const shown = async () => rig.queries.prints(actor(1) as never, await rig.admin.require(id), parsePrintQuery({}));
    await expect(shown()).resolves.toMatchObject({ items: [{ result: null, state: 'printing' }] });
    device.report({ state: 'paused' });
    await rig.settle(id);
    await expect(shown()).resolves.toMatchObject({ items: [{ result: null, state: 'paused' }] });
    device.report({ state: 'finished', progress: 100 });
    await rig.settle(id);
    await expect(shown()).resolves.toMatchObject({ items: [{ result: 'finished', state: null }] });
  });

  it('puts empty values last over all pages and shows the duration it sorts by', async () => {
    const { id } = await rig.addPrinter();
    const insert = (fileName: string, usedMg: number | null, printingSeconds: number) =>
      rig.store.tables.prints.insert({
        printerId: id,
        fileName,
        state: 'finished',
        result: 'finished',
        startedAt: rig.now,
        endedAt: new Date(rig.now.getTime() + 3_600_000),
        usedMg,
        printingSeconds,
      });
    await insert('unknown-1', null, 30);
    await insert('heavy', 9000, 10);
    await insert('light', 1000, 20);
    await insert('unknown-2', null, 40);
    const printer = await rig.admin.require(id);
    const names = async (sortBy: string, sortDirection: string, search = '') => {
      const pages = await Promise.all(
        ['1', '2', '3'].map((page) =>
          rig.queries.prints(
            actor(1) as never,
            printer,
            parsePrintQuery({ sortBy, sortDirection, search, limit: '2', page }),
          ),
        ),
      );
      return pages.flatMap((result) => result.items.map((item) => item.fileName));
    };
    for (const search of ['', 'n']) {
      const expected = search ? ['unknown-1', 'unknown-2'] : ['light', 'heavy', 'unknown-1', 'unknown-2'];
      await expect(names('usedMg', 'asc', search)).resolves.toEqual(expected);
    }
    await expect(names('usedMg', 'desc')).resolves.toEqual(['heavy', 'light', 'unknown-2', 'unknown-1']);
    const byDuration = await rig.queries.prints(
      actor(1) as never,
      printer,
      parsePrintQuery({ sortBy: 'printingSeconds', sortDirection: 'asc' }),
    );
    expect(byDuration.items.map((item) => item.durationSeconds)).toEqual([10, 20, 30, 40]);
  });
});
