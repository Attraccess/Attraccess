import type { DeviceTab, PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import { memo } from 'react';
import type { DeviceUiEntry } from '../../ui/useDeviceUis';
import { PluginPart } from './PluginPart';
import { PluginRender } from './PluginRender';

interface PluginTabProps {
  owner: DeviceUiEntry;
  tab: DeviceTab;
  /** Kept while it does not change (`usePluginDevice`): live values do not render the plugin's tab again. */
  device: PluginDeviceDetails;
}

/** A tab of the device page that its provider's plugin renders. */
export const PluginTab = memo(function PluginTab({ owner, tab, device }: Readonly<PluginTabProps>) {
  return (
    <PluginPart owner={owner} slot="device.tab" partKey={tab.key}>
      <PluginRender render={() => tab.render({ deviceId: device.id, device })} />
    </PluginPart>
  );
});
