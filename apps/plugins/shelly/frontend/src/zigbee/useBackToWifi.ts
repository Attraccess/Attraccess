import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { zigbeeApi, type HostDevice } from './api';
import { backToWifi, leaveZigbee, type BackResult } from './switchRun';

export interface BackToWifiInput {
  /** The linked Zigbee device. */
  deviceId: string;
  /**
   * `replace` changes the flows back first; `leave` is for a Zigbee device that cannot take part any more; `forget`
   * only removes the link, for a Shelly that cannot be reached to switch Zigbee off.
   */
  mode: 'replace' | 'leave' | 'forget';
  /** The flows nobody can change back, to be listed afterwards too. */
  byHand?: HostDevice['flows'];
}

export type BackToWifi = UseMutationResult<BackResult, Error, BackToWifiInput>;

/**
 * "Back to Wi-Fi", held by the ZigbeeSection so that its outcome stays when the link is gone. `onChanged` tells the
 * device page, whatever came of it: some steps may have worked.
 */
export function useBackToWifi(hardwareId: string, onChanged: () => void): BackToWifi {
  return useMutation({
    mutationFn: async ({ deviceId, mode }: BackToWifiInput): Promise<BackResult> => {
      if (mode === 'replace') return backToWifi(zigbeeApi, hardwareId, deviceId);
      const left = { report: null, left: true };
      if (mode === 'leave') return { ...left, ...(await leaveZigbee(zigbeeApi, hardwareId, deviceId)) };
      await zigbeeApi.unlink(hardwareId);
      return { ...left, stillListed: false };
    },
    onSettled: onChanged,
  });
}
