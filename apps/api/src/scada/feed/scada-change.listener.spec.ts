import { MqttServerChangedEvent } from '../../mqtt/mqtt-server-changed.event';
import { ResourceMaintenanceStartedEvent } from '../../resources/maintenances/events/resource-maintenance-started.event';
import type { ScadaPluginDataStore } from '../plugin-data/scada-plugin-data-store.port';
import { LICENSE_KEY_CHANGED_EVENT } from '../../settings/constants';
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

  it('marks the resources of started maintenances dirty on this instance only', () => {
    const feeds = { changed: jest.fn(), changedHere: jest.fn() };
    const listener = new ScadaChangeListener(feeds as unknown as ScadaFeedManager, {} as ScadaPluginDataStore);

    listener.onMaintenanceStarted(new ResourceMaintenanceStartedEvent([5, 7]));

    expect(feeds.changedHere).toHaveBeenCalledWith({ kind: 'resource', ids: [5, 7] });
    expect(feeds.changed).not.toHaveBeenCalled();
  });

  it('reads every resource again after a license change, on this instance and after the feeds followed', async () => {
    const order: string[] = [];
    const feeds = {
      configChanged: jest.fn(async () => {
        await Promise.resolve();
        order.push('feeds');
      }),
      changed: jest.fn(),
      changedHere: jest.fn(() => order.push('resources')),
    };
    const listener = new ScadaChangeListener(feeds as unknown as ScadaFeedManager, {} as ScadaPluginDataStore);

    expect(Reflect.getMetadata('EVENT_LISTENER_METADATA', listener.onLicenseChanged)).toEqual([
      expect.objectContaining({ event: LICENSE_KEY_CHANGED_EVENT }),
    ]);
    await listener.onLicenseChanged();

    expect(order).toEqual(['feeds', 'resources']);
    expect(feeds.changedHere).toHaveBeenCalledWith({ kind: 'all', ids: [] });
    // Every instance gets the license event itself.
    expect(feeds.changed).not.toHaveBeenCalled();
  });
});
