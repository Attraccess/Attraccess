import { PluginLiveUpdatesIdentityProvider } from '@attraccess/plugins-frontend-sdk';
import type { ReactNode } from 'react';
import { PluginSlotBoundary } from '../../../plugins/PluginSlotBoundary';
import type { DeviceUiEntry } from '../../ui/useDeviceUis';

interface PluginPartProps {
  owner: DeviceUiEntry;
  /** What it is: `tab` or `section`, for the error log. */
  slot: 'device.tab' | 'device.section';
  partKey: string;
  children: ReactNode;
}

/** A piece a plugin renders into a device page: one that crashes leaves the rest of the page standing. */
export function PluginPart({ owner, slot, partKey, children }: Readonly<PluginPartProps>) {
  const body = (
    <PluginSlotBoundary pluginName={owner.pluginName ?? undefined} slotId={slot} contributionKey={partKey}>
      {children}
    </PluginSlotBoundary>
  );
  return owner.manifestName ? (
    <PluginLiveUpdatesIdentityProvider name={owner.manifestName}>{body}</PluginLiveUpdatesIdentityProvider>
  ) : (
    body
  );
}
