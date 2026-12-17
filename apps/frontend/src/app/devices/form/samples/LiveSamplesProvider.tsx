import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../../../../hooks/useAuth';
import { MQTT_EXPLORER_PERMISSION } from '../../../mqtt/explorer/permission';
import { usePageVisible } from '../../../mqtt/explorer/usePageVisible';
import type { DraftConnection } from '../model/draft';
import { LiveSamplesContext, type ListeningStatus } from './LiveSamplesContext';
import { LiveSamplesStore } from './LiveSamplesStore';
import { ServerListener } from './ServerListener';

const NONE: ReadonlySet<number> = new Set();

const withOne = (set: ReadonlySet<number>, id: number, isIn: boolean): ReadonlySet<number> => {
  if (set.has(id) === isIn) return set;
  const next = new Set(set);
  if (isIn) next.add(id);
  else next.delete(id);
  return next;
};

interface LiveSamplesProviderProps {
  connections: readonly DraftConnection[];
  children: ReactNode;
}

/**
 * Listens to all messages of each MQTT server the connections use while the form is open and the tab is shown, so its
 * fields can suggest topics, paths and values. One subscription per server, however many fields there are.
 */
export function LiveSamplesProvider({ connections, children }: Readonly<LiveSamplesProviderProps>) {
  const { hasPermission } = useAuth();
  const canListen = hasPermission(MQTT_EXPLORER_PERMISSION);
  const isVisible = usePageVisible();
  const [store] = useState(() => new LiveSamplesStore());
  const [paused, setPausedIds] = useState(NONE);
  const [unavailable, setUnavailableIds] = useState(NONE);
  const [attempts, setAttempts] = useState<ReadonlyMap<number, number>>(new Map());

  const serverKey = [
    ...new Set(connections.flatMap((item) => (item.kind === 'mqtt' && item.serverId !== null ? [item.serverId] : []))),
  ].join(',');
  const serverIds = useMemo(() => (serverKey === '' ? [] : serverKey.split(',').map(Number)), [serverKey]);

  const onWorking = useCallback((id: number) => setUnavailableIds((ids) => withOne(ids, id, false)), []);
  const onUnavailable = useCallback((id: number) => setUnavailableIds((ids) => withOne(ids, id, true)), []);
  const value = useMemo(
    () => ({
      store,
      statusOf: (id: number): ListeningStatus => {
        if (!canListen) return 'off';
        if (paused.has(id)) return 'paused';
        return unavailable.has(id) ? 'unavailable' : 'listening';
      },
      setPaused: (id: number, isPaused: boolean) => setPausedIds((ids) => withOne(ids, id, isPaused)),
      retry: (id: number) => setAttempts((all) => new Map(all).set(id, (all.get(id) ?? 0) + 1)),
    }),
    [store, canListen, paused, unavailable],
  );

  return (
    <LiveSamplesContext value={value}>
      {canListen &&
        serverIds.map((id) => (
          <ServerListener
            // Another attempt is a new subscription.
            key={`${id}:${attempts.get(id) ?? 0}`}
            serverId={id}
            enabled={isVisible && !paused.has(id)}
            store={store}
            onWorking={onWorking}
            onUnavailable={onUnavailable}
          />
        ))}
      {children}
    </LiveSamplesContext>
  );
}
