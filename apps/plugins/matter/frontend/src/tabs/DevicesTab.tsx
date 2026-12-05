import { useParams } from 'react-router-dom';
import { DeviceDetailPage } from '../devices/DeviceDetailPage';
import { DeviceList } from '../devices/DeviceList';

/**
 * Devices: the list at `/matter/devices` and one device at `/matter/devices/:nodeId`, both under the same tab.
 * Visible with `matter.devices.read`; lifecycle actions and name edits need `matter.devices.manage`. Direct commands
 * (`matter.devices.command-direct`) are the test controls on the device page.
 */
export function DevicesTab() {
  const { nodeId } = useParams<{ nodeId: string }>();
  // Keyed: the route stays mounted from one device to another, and nothing of one page (an unlock) may carry over.
  return nodeId ? <DeviceDetailPage key={nodeId} nodeId={nodeId} /> : <DeviceList />;
}
