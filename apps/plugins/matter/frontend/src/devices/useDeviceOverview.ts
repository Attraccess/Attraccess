import type { MatterResource } from '../matterResource';
import { queryKeys } from '../queryKeys';
import { useMatterLiveQuery } from '../useMatterLiveQuery';
import { getOverview, type DeviceOverviewView } from './api';

/**
 * Every battery and every active alarm of the fabric, read again when the devices change, and at most every few seconds
 * when a battery or an alarm may have changed (both signalled on the `devices` topic). Shared by the device list's chips
 * and the Batteries tab; only requested with `enabled` (`matter.devices.read`).
 */
export function useDeviceOverview(enabled: boolean): MatterResource<DeviceOverviewView> {
  return useMatterLiveQuery({
    queryKey: queryKeys.overview(),
    queryFn: () => getOverview(),
    enabled,
    topic: 'devices',
  });
}
