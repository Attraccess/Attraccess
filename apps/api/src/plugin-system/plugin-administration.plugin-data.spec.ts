import { BadRequestException } from '@nestjs/common';
import { PluginAdministrationService } from './plugin-administration.service';
import type { PluginDataSummary } from './plugin-data.service';
import { PluginService } from './plugin.service';

const actor = { userId: 42, authenticationMethod: 'session' } as never;

const summary = (overrides: Partial<PluginDataSummary> = {}): PluginDataSummary => ({
  pluginName: 'demo',
  pluginId: 'demo-id',
  installed: true,
  tables: ['plugin_demo_items'],
  readers: 1,
  bleEndpoints: 0,
  hasData: true,
  protected: false,
  protectionReason: null,
  storageUnknown: false,
  ...overrides,
});

/** The removal paths with every collaborator faked; `order` records the steps in the order they ran. */
function setup(options: { npm: boolean; data?: PluginDataSummary; complete?: boolean }) {
  const order: string[] = [];
  const manifest = { id: 'demo-id', name: 'demo', version: '1.0.0', pluginDirectory: 'demo-folder' };
  jest.spyOn(PluginService, 'getManifestById').mockReturnValue(manifest as never);
  jest.spyOn(PluginService, 'getDiscoveredPlugins').mockReturnValue([manifest] as never);
  const installed = { name: '@acme/demo', version: '1.0.0', installPath: 'demo-folder', registryId: 'npm' };
  const npm = {
    findInstalledByPluginId: jest.fn().mockReturnValue(options.npm ? installed : undefined),
    listInstalled: jest.fn().mockReturnValue(options.npm ? [installed] : []),
    removalPlan: jest.fn().mockReturnValue([installed]),
    removeInstalled: jest.fn(async () => void order.push('remove files')),
  };
  const uninstall = {
    deletePlugin: jest.fn(async () => void order.push('remove files')),
    stopRemovedPlugin: jest.fn(async () => undefined),
    clearHealthEntries: jest.fn(async () => undefined),
  };
  const data = summary(options.data);
  const pluginData = {
    summaryOf: jest.fn(async () => data),
    findRemoved: jest.fn(async () => ({ ...data, installed: false })),
    listRemoved: jest.fn(async () => [data]),
    assertDeletable: jest.fn((target: PluginDataSummary, confirmation?: string) => {
      if (target.protected && confirmation !== target.pluginName) throw new BadRequestException('protected');
    }),
    deleteData: jest.fn(async (target: PluginDataSummary) => {
      order.push('delete data');
      return {
        pluginName: target.pluginName,
        pluginId: target.pluginId,
        tables: target.tables.length,
        readers: target.readers,
        bleEndpoints: target.bleEndpoints,
        protected: target.protected,
        complete: options.complete ?? true,
      };
    }),
  };
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  const administration = new PluginAdministrationService(
    {} as never,
    uninstall as never,
    npm as never,
    pluginData as never,
    audit as never,
  );
  const audited = () => audit.record.mock.calls.map(([event]) => event);
  return { administration, pluginData, audited, order };
}

describe('PluginAdministrationService plugin data', () => {
  afterEach(() => jest.restoreAllMocks());

  describe.each([
    ['an uploaded plugin', false],
    ['an npm plugin', true],
  ])('removing %s', (_kind, npm) => {
    it('keeps its data by default', async () => {
      const { administration, pluginData, order } = setup({ npm });

      await expect(administration.deletePlugin('demo-id', actor)).resolves.toEqual({ dataDeletionIncomplete: [] });

      expect(order).toEqual(['remove files']);
      expect(pluginData.deleteData).not.toHaveBeenCalled();
    });

    it('deletes its data after its files when asked, and audits the delete', async () => {
      const { administration, audited, order } = setup({ npm });

      await administration.deletePlugin('demo-id', actor, { deleteData: true });

      expect(order).toEqual(['remove files', 'delete data']);
      expect(audited().at(-1)).toMatchObject({
        action: 'plugin.data_deleted',
        outcome: 'succeeded',
        details: { pluginId: 'demo-id', pluginName: 'demo', tables: 1, readers: 1, protected: 0, source: 'uninstall' },
      });
    });

    it('refuses to delete protected data without the plugin name, before anything is removed', async () => {
      const { administration, order } = setup({ npm, data: summary({ protected: true }) });

      await expect(administration.deletePlugin('demo-id', actor, { deleteData: true })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(order).toEqual([]);

      await administration.deletePlugin('demo-id', actor, { deleteData: true, confirmation: 'demo' });
      expect(order).toEqual(['remove files', 'delete data']);
    });

    it('removes a plugin with protected data that keeps its data without any confirmation', async () => {
      const { administration, order } = setup({ npm, data: summary({ protected: true }) });

      await administration.deletePlugin('demo-id', actor);

      expect(order).toEqual(['remove files']);
    });

    it('reports a failed data delete without failing the removal, and audits it as failed', async () => {
      const { administration, audited } = setup({ npm, complete: false });

      await expect(administration.deletePlugin('demo-id', actor, { deleteData: true })).resolves.toEqual({
        dataDeletionIncomplete: ['demo'],
      });
      expect(audited().at(-1)).toMatchObject({ action: 'plugin.data_deleted', outcome: 'failed' });
    });
  });

  it('deletes the data of every plugin an npm removal takes, with one confirmation per protected plugin', async () => {
    const { administration, pluginData } = setup({ npm: true, data: summary({ protected: true }) });

    await expect(
      administration.removePackageGraph('@acme/demo', [], actor, { deleteData: true, confirmations: ['other'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await administration.removePackageGraph('@acme/demo', [], actor, { deleteData: true, confirmations: ['demo'] });

    expect(pluginData.deleteData).toHaveBeenCalledTimes(1);
  });

  it('deletes the data of a removed plugin with the same protection check and audits its source', async () => {
    const { administration, audited } = setup({ npm: false, data: summary({ protected: true }) });

    await expect(administration.deleteRemovedPluginData('demo-id', undefined, actor)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await administration.deleteRemovedPluginData('demo-id', 'demo', actor);

    expect(audited()).toEqual([
      expect.objectContaining({
        action: 'plugin.data_deleted',
        details: expect.objectContaining({ protected: 1, source: 'removed-plugin' }),
      }),
    ]);
  });
});
