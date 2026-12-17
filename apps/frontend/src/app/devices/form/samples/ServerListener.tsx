import { useEffect } from 'react';
import { useLiveUpdates } from '../../../../utils/live-updates';
import type { MqttExplorerLiveEvent } from '../../../../utils/live-updates/types';
import type { LiveSamplesStore } from './LiveSamplesStore';

/** Every topic: the form does not know yet which ones the device uses. */
const ALL_TOPICS = '#';

interface ServerListenerProps {
  serverId: number;
  enabled: boolean;
  store: LiveSamplesStore;
  /** The subscription (re)starts, or a batch came: it works. */
  onWorking: (serverId: number) => void;
  onUnavailable: (serverId: number) => void;
}

/** One live subscription to all messages of a server, collected into the store. */
export function ServerListener({ serverId, enabled, store, onWorking, onUnavailable }: Readonly<ServerListenerProps>) {
  useEffect(() => {
    if (enabled) onWorking(serverId);
  }, [enabled, serverId, onWorking]);
  useLiveUpdates({
    topic: 'mqtt-messages',
    mqttServerId: serverId,
    filter: ALL_TOPICS,
    enabled,
    onUpdate: (event: MqttExplorerLiveEvent) => {
      onWorking(serverId);
      store.add(serverId, event.messages);
    },
    onUnavailable: () => onUnavailable(serverId),
  });
  return null;
}
