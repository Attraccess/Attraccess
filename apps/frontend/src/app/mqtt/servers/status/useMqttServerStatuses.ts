import { useMqttServersGetStatus, type MqttServerConnectionStatus } from '@attraccess/react-query-client';
import { usePageVisible } from '../../explorer/usePageVisible';

export const STATUS_POLL_INTERVAL_MS = 5000;

/** The connection state of every MQTT server by id, refreshed every few seconds while the tab is shown. */
export function useMqttServerStatuses() {
  const visible = usePageVisible();
  const { data } = useMqttServersGetStatus({}, undefined, {
    refetchInterval: visible ? STATUS_POLL_INTERVAL_MS : false,
  });
  return (data ?? {}) as Record<string, MqttServerConnectionStatus | undefined>;
}
