import { DeviceDefinition } from './DeviceDefinition';

interface HttpDeviceDefinitionProps {
  deviceId: string;
  onSaved: () => void;
}

/** The Settings tab of a saved HTTP device: General, Connection, States and Actions. */
export function HttpDeviceDefinition({ deviceId, onSaved }: Readonly<HttpDeviceDefinitionProps>) {
  return <DeviceDefinition kind="http" deviceId={deviceId} onSaved={onSaved} />;
}
