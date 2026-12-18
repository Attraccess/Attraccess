import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { DeviceFlows } from '../DeviceFlows';

/** The flows that use the device. */
export function FlowsTab({ device }: Readonly<{ device: DeviceDetailsDto }>) {
  return <DeviceFlows flows={device.flows} parts={device.parts} />;
}
