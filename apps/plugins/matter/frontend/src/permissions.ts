// What the signed-in user may do on the Matter page. The host pushes the auth state, including the effective
// permission keys, through `onApiAuthStateChange`; the page reads it here to hide the controls (and skip the requests)
// the API would refuse with 403. The API enforces every key on its own.
import { hasPluginAuthPermission, type AttraccessFrontendPluginAuthData } from '@attraccess/plugins-frontend-sdk';
import { useMemo, useSyncExternalStore } from 'react';
import {
  MATTER_DEVICES_COMMAND_DIRECT,
  MATTER_DEVICES_COMMISSION,
  MATTER_DEVICES_MANAGE,
  MATTER_DEVICES_READ,
  THREAD_NETWORK_MANAGE,
  THREAD_NETWORK_READ,
} from '../../backend/permission-keys';

let authData: AttraccessFrontendPluginAuthData | null = null;
const listeners = new Set<() => void>();

export function setMatterAuthData(next: AttraccessFrontendPluginAuthData | null): void {
  authData = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export interface MatterPermissions {
  /** Whether the host has pushed the auth state yet. Until then nothing is known, not "no permissions". */
  known: boolean;
  /** Status views and the device list and detail: `matter.devices.read`. */
  canRead: boolean;
  /**
   * Settings, fabric creation and renaming devices.
   * Only together with `canRead`: the manage controls sit in the read views, so `matter.devices.manage` alone shows
   * nothing.
   */
  canManage: boolean;
  /** Adding devices, removing them from the fabric and sharing them: `matter.devices.commission`. */
  canCommission: boolean;
  /** Test commands from the device page (`matter.devices.command-direct`). */
  canCommandDirect: boolean;
  /** The Thread network views: `thread.network.read`. */
  canReadThread: boolean;
  /** Thread manage actions (`thread.network.manage`), with `canReadThread`. None exist yet. */
  canManageThread: boolean;
}

/** The permissions an auth state grants. */
export function matterPermissionsOf(current: AttraccessFrontendPluginAuthData | null): MatterPermissions {
  const has = (key: string) => hasPluginAuthPermission(current, key);
  const canRead = has(MATTER_DEVICES_READ);
  const canReadThread = has(THREAD_NETWORK_READ);
  return {
    known: current !== null,
    canRead,
    canManage: canRead && has(MATTER_DEVICES_MANAGE),
    canCommission: has(MATTER_DEVICES_COMMISSION),
    canCommandDirect: has(MATTER_DEVICES_COMMAND_DIRECT),
    canReadThread,
    canManageThread: canReadThread && has(THREAD_NETWORK_MANAGE),
  };
}

/** The permissions right now, for the host's visibility callbacks (outside a component). */
export const currentMatterPermissions = (): MatterPermissions => matterPermissionsOf(authData);

export function useMatterPermissions(): MatterPermissions {
  const current = useSyncExternalStore(subscribe, () => authData);
  // One object per auth state, so memos and effects that depend on the permissions do not rerun on every render.
  return useMemo(() => matterPermissionsOf(current), [current]);
}
