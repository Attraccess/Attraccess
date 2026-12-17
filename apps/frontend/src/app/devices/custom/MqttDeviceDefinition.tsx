import { DeviceDefinition } from './DeviceDefinition';

interface MqttDeviceDefinitionProps {
  deviceId: string;
  onSaved: () => void;
}

/** The Settings tab of a saved MQTT device: General, Server, Availability, States, Events and Actions. */
export function MqttDeviceDefinition({ deviceId, onSaved }: Readonly<MqttDeviceDefinitionProps>) {
  return <DeviceDefinition kind="mqtt" deviceId={deviceId} onSaved={onSaved} />;
}
