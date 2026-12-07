import { useCallback } from 'react';
import { useMatterLive } from '../useMatterLive';
import { useMatterResource, type MatterResource } from '../useMatterResource';
import { getOverview, type DeviceOverviewView } from './api';

/**
 * Every battery and every active alarm of the fabric, read again when the devices change, and at most every few seconds
 * when a battery or an alarm may have changed (both signalled on the `devices` topic). Shared by the device list's chips
 * and the Batteries tab; only requested with `enabled` (`matter.devices.read`).
 */
export function useDeviceOverview(enabled: boolean): MatterResource<DeviceOverviewView> {
  const load = useCallback(() => getOverview(), []);
  const resource = useMatterResource(load, enabled, { live: true });
  useMatterLive({ topic: 'devices', enabled, refetch: resource.refetch });
  return resource;
}
