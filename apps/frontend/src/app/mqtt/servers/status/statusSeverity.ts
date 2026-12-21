import type { MqttServerConnectionStatus } from '@attraccess/react-query-client';

/** Sort position of a state: errors first, then what is still trying, then what works, then what is idle. */
export const STATUS_SEVERITY: Record<MqttServerConnectionStatus['state'], number> = {
  error: 0,
  connecting: 1,
  connected: 2,
  not_in_use: 3,
};
