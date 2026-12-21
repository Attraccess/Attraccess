import { useMqttServersGetStatus, type MqttServerConnectionStatus } from '@attraccess/react-query-client';
import { usePageVisible } from '../../explorer/usePageVisible';

export const STATUS_POLL_INTERVAL_MS = 5000;

export interface MqttServerStatuses {
  /** By server id; a server without an entry (or every server, when the request failed) has an unknown state. */
  statuses: Record<string, MqttServerConnectionStatus | undefined>;
  /** The first answer has not arrived yet. */
  isLoading: boolean;
}

/** The connection state of every MQTT server by id, refreshed every few seconds while the tab is shown. */
export function useMqttServerStatuses(): MqttServerStatuses {
  const visible = usePageVisible();
  const { data, isLoading } = useMqttServersGetStatus({}, undefined, {
    refetchInterval: visible ? STATUS_POLL_INTERVAL_MS : false,
  });
  return {
    statuses: (data ?? {}) as Record<string, MqttServerConnectionStatus | undefined>,
    isLoading: isLoading === true,
  };
}
