import { PrinterRig } from '../testing/rig.test-utils';
import { parsePrintQuery } from './machine.controller';
import { PrintersController } from './printers.controller';

describe('managing printers over the API', () => {
  let rig: PrinterRig;
  let controller: PrintersController;

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    controller = new PrintersController(rig.admin, rig.store, rig.connections);
  });
  afterEach(() => rig.stop());

  it('keeps the settings within their limits and keeps what is not sent', async () => {
    await expect(controller.saveSettings({ retentionDays: null, maxUploadMb: 300 })).resolves.toEqual({
      retentionDays: null,
      maxUploadMb: 300,
    });
    await expect(controller.saveSettings({})).resolves.toEqual({ retentionDays: null, maxUploadMb: 300 });
    await expect(controller.saveSettings({ retentionDays: 30 })).resolves.toMatchObject({ retentionDays: 30 });
    for (const retentionDays of [0, 40_000])
      await expect(controller.saveSettings({ retentionDays })).rejects.toThrow('between 1 and 36500');
    for (const maxUploadMb of [0, 5000])
      await expect(controller.saveSettings({ maxUploadMb })).rejects.toThrow('between 1 and 2000 MB');
  });

  it('asks only brands with a confirmation flow, and only at a plain address', async () => {
    await expect(controller.authorizeStart({ driver: 'nobody', host: 'a' })).rejects.toThrow('no confirmation flow');
    await expect(controller.authorizeStart({ driver: 'moonraker', host: 'a' })).rejects.toThrow('no confirmation flow');
    const authorize = {
      start: jest.fn(async () => null),
      poll: jest.fn(async () => ({ status: 'pending' as const })),
    };
    Object.assign(rig.brand.driver, { authorize });
    await expect(controller.authorizeStart({ driver: 'moonraker', host: 'a/b' })).rejects.toThrow('host name');
    for (const port of [0, 65_536])
      await expect(controller.authorizeStart({ driver: 'moonraker', host: 'a', port })).rejects.toThrow('port');
    await expect(controller.authorizeStart({ driver: 'moonraker', host: ' a ' })).resolves.toEqual({
      token: null,
      confirmUrl: null,
    });
    await controller.authorizePoll({ driver: 'moonraker', host: 'a', port: 81, token: 't' });
    expect(authorize.poll).toHaveBeenCalledWith(
      expect.objectContaining({ host: 'a', port: 81 }),
      't',
      expect.anything(),
    );
    delete (rig.brand.driver as { authorize?: unknown }).authorize;
  });

  it('names the brands and the stored printers', async () => {
    const { id } = await rig.addPrinter('one.local');
    expect(controller.setup()).toEqual([
      expect.objectContaining({
        id: 'moonraker',
        authorize: false,
        description: rig.brand.driver.description,
        steps: rig.brand.driver.steps,
        statusOnlyHelp: rig.brand.driver.statusOnlyHelp,
      }),
    ]);
    await expect(controller.list()).resolves.toEqual([{ id, name: 'one.local', driver: 'moonraker', resourceId: 1 }]);
  });

  it('reads the history query and ignores what it does not know', () => {
    expect(parsePrintQuery({})).toEqual({
      page: 1,
      limit: 20,
      sortBy: 'startedAt',
      sortDirection: 'desc',
      search: '',
      result: null,
      userId: null,
    });
    expect(
      parsePrintQuery({
        page: '3',
        limit: '1000',
        sortBy: 'fileName',
        sortDirection: 'asc',
        search: '  cube ',
        result: 'finished',
        userId: '7',
      }),
    ).toEqual({
      page: 3,
      limit: 100,
      sortBy: 'fileName',
      sortDirection: 'asc',
      search: 'cube',
      result: 'finished',
      userId: 7,
    });
    expect(parsePrintQuery({ userId: 'none', sortBy: 'x', result: 'x', page: '-1' })).toMatchObject({
      userId: 'none',
      sortBy: 'startedAt',
      result: null,
      page: 1,
    });
    expect(parsePrintQuery({ userId: 'x' }).userId).toBeNull();
  });
});
