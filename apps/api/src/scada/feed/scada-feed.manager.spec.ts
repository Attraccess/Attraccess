import { Logger } from '@nestjs/common';
import type { ScadaPluginDataStore } from '../plugin-data/scada-plugin-data-store.port';
import type { ScadaPluginFeeds } from '../plugin-data/scada-plugin-feeds';
import { ScadaFeedManager } from './scada-feed.manager';
import type { ScadaFeedStore } from './scada-feed-store.port';

function managerWith(pluginData: Partial<ScadaPluginDataStore>) {
  const cluster = {
    enabled: false,
    instanceId: 'test',
    bus: { on: () => undefined, broadcast: async () => undefined },
    presence: {
      onReaderConnected: () => undefined,
      onReaderDisconnected: () => undefined,
      onReaderLost: () => undefined,
    },
  };
  return new ScadaFeedManager(
    { listEnabled: async () => [] } as unknown as ScadaFeedStore,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    cluster as never,
    pluginData as ScadaPluginDataStore,
    { refresh: async () => undefined } as unknown as ScadaPluginFeeds,
  );
}

describe('ScadaFeedManager', () => {
  it('deletes plugin values of feeds that are gone at every reconcile, and goes on when that fails', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const deleteFeedValuesWithoutFeed = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new Error('database away'))
      .mockResolvedValue(undefined);
    const manager = managerWith({ deleteFeedValuesWithoutFeed });

    await manager.reconcile();
    await manager.reconcile();

    expect(deleteFeedValuesWithoutFeed).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('database away'));
    warn.mockRestore();
  });
});
