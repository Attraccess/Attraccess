import { MqttServerChangedEvent } from '../../mqtt/mqtt-server-changed.event';
import type { ScadaPluginDataStore } from '../plugin-data/scada-plugin-data-store.port';
import { ScadaChangeListener } from './scada-change.listener';
import type { ScadaFeedManager } from './scada-feed.manager';

describe('ScadaChangeListener', () => {
  it('deletes the plugin values of the changed server only, and only if it is gone, without reading every record', async () => {
    const pluginData = {
      deleteFeedValuesOfDeletedServer: jest.fn(async () => undefined),
      deleteFeedValuesWithoutFeed: jest.fn(async () => undefined),
    };
    const listener = new ScadaChangeListener({} as ScadaFeedManager, pluginData as unknown as ScadaPluginDataStore);

    await listener.onServerGone(new MqttServerChangedEvent(3));

    expect(pluginData.deleteFeedValuesOfDeletedServer).toHaveBeenCalledWith(3);
    expect(pluginData.deleteFeedValuesWithoutFeed).not.toHaveBeenCalled();
  });
});
