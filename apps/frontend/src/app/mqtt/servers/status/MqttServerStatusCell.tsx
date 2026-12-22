import type { MqttServerConnectionStatus } from '@attraccess/react-query-client';
import { MqttServerStatusChip } from './MqttServerStatusChip';
import { useStatusDetail } from './useStatusDetail';

interface MqttServerStatusCellProps {
  status: MqttServerConnectionStatus | undefined;
  serverId: number;
  /** The first status answer has not arrived yet: nothing rather than an "unknown" chip that flashes. */
  isLoading: boolean;
}

/** The Status column of the server list: the chip and, under it, the error or since when it is retrying. */
export function MqttServerStatusCell({ status, serverId, isLoading }: Readonly<MqttServerStatusCellProps>) {
  const detail = useStatusDetail(status);
  if (isLoading) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      <MqttServerStatusChip status={status} data-cy={`mqtt-server-list-status-${serverId}`} />
      {detail && <span className="text-xs text-muted break-words max-w-xs">{detail}</span>}
    </div>
  );
}
