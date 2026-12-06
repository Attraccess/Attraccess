import { Navigate, useParams } from 'react-router-dom';
import { DeviceDetailPage } from '../devices/DeviceDetailPage';
import { DeviceList } from '../devices/DeviceList';
import { matterTabPath } from '../matterPaths';

/**
 * Devices: the list at `/matter/devices` and one device at `/matter/devices/:nodeId`, both under the same tab.
 * Visible with `matter.devices.read`; renaming needs `matter.devices.manage`. Direct commands
 * (`matter.devices.command-direct`) are the test controls on the device page.
 */
export function DevicesTab() {
  const { nodeId } = useParams<{ nodeId: string }>();
  // A typed or outdated address that is no Matter node ID (a decimal number) leads to the list.
  if (nodeId && !/^\d{1,20}$/.test(nodeId)) return <Navigate to={matterTabPath('devices')} replace />;
  // Keyed: the route stays mounted from one device to another, and nothing of one page (an unlock) may carry over.
  return nodeId ? <DeviceDetailPage key={nodeId} nodeId={nodeId} /> : <DeviceList />;
}
