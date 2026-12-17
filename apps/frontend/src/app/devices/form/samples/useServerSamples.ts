import { useSyncExternalStore } from 'react';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftConnection } from '../model/draft';
import { useLiveSamples } from './LiveSamplesContext';
import { NO_SAMPLES, type ServerSamples } from './serverSamples';

function serverOf(connections: readonly DraftConnection[], connectionId: string | null): number | null {
  const connection = connections.find(({ id }) => id === connectionId);
  return connection?.kind === 'mqtt' ? connection.serverId : null;
}

const noSubscription = () => () => undefined;

/** What was seen on the MQTT server of a connection, by server id or by the connection's id. */
export function useServerSamples(server: { serverId: number | null } | { connectionId: string | null }): ServerSamples {
  const live = useLiveSamples();
  const { draft } = useDeviceForm();
  const serverId = 'serverId' in server ? server.serverId : serverOf(draft.connections, server.connectionId);
  return useSyncExternalStore(
    live?.store.subscribe ?? noSubscription,
    () => live?.store.of(serverId) ?? NO_SAMPLES,
    () => NO_SAMPLES,
  );
}
