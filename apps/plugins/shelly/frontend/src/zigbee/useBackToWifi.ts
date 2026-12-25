import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { zigbeeApi, type HostDevice, type ReplacementReport } from './api';
import { backToWifi, leaveZigbee } from './switchRun';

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

/** Null without a flow report. */
export type BackToWifi = UseMutationResult<ReplacementReport | null, Error, BackToWifiInput>;

/** "Back to Wi-Fi", held by the ZigbeeSection so that its outcome stays when the link is gone. */
export function useBackToWifi(hardwareId: string): BackToWifi {
  return useMutation({
    mutationFn: async ({ deviceId, mode }: BackToWifiInput) => {
      if (mode === 'replace') return backToWifi(zigbeeApi, hardwareId, deviceId);
      if (mode === 'forget') await zigbeeApi.unlink(hardwareId);
      else await leaveZigbee(zigbeeApi, hardwareId, deviceId);
      return null;
    },
  });
}
