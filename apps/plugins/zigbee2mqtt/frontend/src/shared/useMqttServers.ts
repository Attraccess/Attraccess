import { useQuery } from '@tanstack/react-query';
import { listMqttServers } from '../api';

/** The MQTT servers set up in Attraccess. Shared by the connection form, its list and the discovery. */
export function useMqttServers() {
  return useQuery({ queryKey: ['zigbee2mqtt', 'mqtt-servers'], queryFn: listMqttServers });
}
