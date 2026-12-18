import type { DeviceTab } from '@attraccess/plugins-frontend-sdk';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import type { DeviceUiEntry } from '../../ui/useDeviceUis';
import { toPluginDevice } from '../toPluginDevice';
import { PluginPart } from './PluginPart';
import { PluginRender } from './PluginRender';

interface PluginTabProps {
  owner: DeviceUiEntry;
  tab: DeviceTab;
  device: DeviceDetailsDto;
}

/** A tab of the device page that its provider's plugin renders. */
export function PluginTab({ owner, tab, device }: Readonly<PluginTabProps>) {
  return (
    <PluginPart owner={owner} slot="device.tab" partKey={tab.key}>
      <PluginRender render={() => tab.render({ deviceId: device.id, device: toPluginDevice(device) })} />
    </PluginPart>
  );
}
