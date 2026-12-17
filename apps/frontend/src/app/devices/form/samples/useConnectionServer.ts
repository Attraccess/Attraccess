import { useDeviceForm } from '../DeviceFormContext';

/** The MQTT server of a connection of the draft, for the fields and lists that suggest from what it heard. */
export function useConnectionServer(connectionId: string | null): number | null {
  const { draft } = useDeviceForm();
  const connection = draft.connections.find(({ id }) => id === connectionId);
  return connection?.kind === 'mqtt' ? connection.serverId : null;
}
