import { BadRequestException } from '@nestjs/common';
import { PluginAdministrationService } from './plugin-administration.service';
import { PLUGIN_DATA_TARGET, type PluginDataSummary } from './plugin-data.service';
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
  [PLUGIN_DATA_TARGET]: { ids: ['demo-id'], record: null },
  ...overrides,
});

/** The removal paths with every collaborator faked; `order` records the steps in the order they ran. */
function setup(options: {
  npm: boolean;
  data?: PluginDataSummary;
  complete?: boolean;
  /** Further plugins an npm removal takes with it (its dependants), each with its data. */
  dependants?: PluginDataSummary[];
}) {
  const order: string[] = [];
  const data = summary(options.data);
  const all = [data, ...(options.dependants ?? [])];
  const manifests = all.map(({ pluginName, pluginId }) => ({
    id: pluginId,
    name: pluginName,
    version: '1.0.0',
    pluginDirectory: `${pluginName}-folder`,
  }));
  jest.spyOn(PluginService, 'getManifestById').mockReturnValue(manifests[0] as never);
  jest.spyOn(PluginService, 'getDiscoveredPlugins').mockReturnValue(manifests as never);
  const packages = all.map(({ pluginName }) => ({
    name: `@acme/${pluginName}`,
    version: '1.0.0',
    installPath: `${pluginName}-folder`,
    registryId: 'npm',
  }));
  const installed = packages[0];
  const npm = {
    findInstalledByPluginId: jest.fn().mockReturnValue(options.npm ? installed : undefined),
    listInstalled: jest.fn().mockReturnValue(options.npm ? packages : []),
    removalPlan: jest.fn().mockReturnValue(packages),
    removeInstalled: jest.fn(async () => void order.push('remove files')),
  };
  const uninstall = {
    deletePlugin: jest.fn(async () => void order.push('remove files')),
    stopRemovedPlugin: jest.fn(async (id: string) => void order.push(`stop ${id}`)),
    clearHealthEntries: jest.fn(async (name: string) => void order.push(`clear health ${name}`)),
  };
  const summaryOf = (manifest: { id: string }) =>
    all.find(({ pluginId }) => pluginId === manifest.id) as PluginDataSummary;
  const pluginData = {
    summaryOf: jest.fn(async (manifest: { id: string }) => summaryOf(manifest)),
    summariesOf: jest.fn(async (of: Array<{ id: string }>) => of.map(summaryOf)),
    findRemoved: jest.fn(async () => ({ ...data, installed: false })),
    listRemoved: jest.fn(async () => [data]),
    assertDeletable: jest.fn((target: PluginDataSummary, confirmation?: string) => {
      if (target.protected && confirmation !== target.pluginName) throw new BadRequestException('protected');
    }),
    deleteData: jest.fn(async (target: PluginDataSummary) => {
      order.push(all.length > 1 ? `delete data ${target.pluginName}` : 'delete data');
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
  return { administration, pluginData, audited, order, npm };
}

/** What an npm removal runs after its file transaction (an uploaded plugin's removal does this in deletePlugin). */
const STOPPED = ['stop demo-id', 'clear health demo'];

describe('PluginAdministrationService plugin data', () => {
  afterEach(() => jest.restoreAllMocks());

  describe.each([
    ['an uploaded plugin', false],
    ['an npm plugin', true],
  ])('removing %s', (_kind, npm) => {
    const afterFiles = npm ? STOPPED : [];

    it('keeps its data by default', async () => {
      const { administration, pluginData, order } = setup({ npm });

      await expect(administration.deletePlugin('demo-id', actor)).resolves.toEqual({ dataDeletionIncomplete: [] });

      // An npm plugin's running code is stopped and its health entries cleared after its files went, as without npm.
      expect(order).toEqual(['remove files', ...afterFiles]);
      expect(pluginData.deleteData).not.toHaveBeenCalled();
    });

    it('deletes its data after its files when asked, and audits the delete', async () => {
      const { administration, audited, order } = setup({ npm });

      await administration.deletePlugin('demo-id', actor, { deleteData: true });

      expect(order).toEqual(['remove files', ...afterFiles, 'delete data']);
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
      expect(order).toEqual(['remove files', ...afterFiles, 'delete data']);
    });

    it('removes a plugin with protected data that keeps its data without any confirmation', async () => {
      const { administration, order } = setup({ npm, data: summary({ protected: true }) });

      await administration.deletePlugin('demo-id', actor);

      expect(order).toEqual(['remove files', ...afterFiles]);
    });

    it('reports a failed data delete without failing the removal, and audits it as failed', async () => {
      const { administration, audited } = setup({ npm, complete: false });

      await expect(administration.deletePlugin('demo-id', actor, { deleteData: true })).resolves.toEqual({
        dataDeletionIncomplete: ['demo'],
      });
      expect(audited().at(-1)).toMatchObject({ action: 'plugin.data_deleted', outcome: 'failed' });
    });

    it('audits a data delete that throws as failed instead of failing the removal', async () => {
      const { administration, pluginData, audited } = setup({ npm });
      pluginData.deleteData.mockRejectedValueOnce(new Error('connection lost'));

      await expect(administration.deletePlugin('demo-id', actor, { deleteData: true })).resolves.toEqual({
        dataDeletionIncomplete: ['demo'],
      });
      expect(audited().at(-1)).toMatchObject({ action: 'plugin.data_deleted', outcome: 'failed' });
    });
  });

  describe('an npm removal that takes a dependant with protected data', () => {
    const dependants = [summary({ pluginName: 'shield', pluginId: 'shield-id', protected: true })];
    const removeGraph = (administration: PluginAdministrationService, confirmations: string[]) =>
      administration.removePackageGraph('@acme/demo', ['@acme/shield'], actor, { deleteData: true, confirmations });

    it('refuses without the protected plugin’s name before anything is removed', async () => {
      const { administration, order, pluginData } = setup({ npm: true, dependants });

      await expect(removeGraph(administration, ['demo'])).rejects.toBeInstanceOf(BadRequestException);

      expect(order).toEqual([]);
      expect(pluginData.summariesOf).toHaveBeenCalledTimes(1);
    });

    it('deletes the data of both plugins after their files, and audits each delete', async () => {
      const { administration, order, audited } = setup({ npm: true, dependants });

      await expect(removeGraph(administration, ['shield'])).resolves.toEqual({ dataDeletionIncomplete: [] });

      expect(order).toEqual([
        'remove files',
        'stop demo-id',
        'stop shield-id',
        'clear health demo',
        'clear health shield',
        'delete data demo',
        'delete data shield',
      ]);
      expect(audited().filter(({ action }) => action === 'plugin.data_deleted')).toEqual([
        expect.objectContaining({ details: expect.objectContaining({ pluginName: 'demo', protected: 0 }) }),
        expect.objectContaining({ details: expect.objectContaining({ pluginName: 'shield', protected: 1 }) }),
      ]);
    });

    it('audits every plugin and goes on when one delete fails', async () => {
      const { administration, pluginData, audited } = setup({ npm: true, dependants });
      pluginData.deleteData.mockRejectedValueOnce(new Error('connection lost'));

      await expect(removeGraph(administration, ['shield'])).resolves.toEqual({ dataDeletionIncomplete: ['demo'] });

      expect(pluginData.deleteData).toHaveBeenCalledTimes(2);
      expect(
        audited()
          .filter(({ action }) => action === 'plugin.data_deleted')
          .map(({ outcome }) => outcome),
      ).toEqual(['failed', 'succeeded']);
    });

    it('lists both plugins with their data in the removal plan, read once', async () => {
      const { administration, pluginData } = setup({ npm: true, dependants });

      const plan = await administration.removalPlan('@acme/demo');

      expect(plan.map(({ name, data }) => [name, data?.protected])).toEqual([
        ['@acme/demo', false],
        ['@acme/shield', true],
      ]);
      expect(pluginData.summariesOf).toHaveBeenCalledTimes(1);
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
