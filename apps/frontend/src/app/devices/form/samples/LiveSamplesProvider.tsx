import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../../../../hooks/useAuth';
import { MQTT_EXPLORER_PERMISSION } from '../../../mqtt/explorer/permission';
import { usePageVisible } from '../../../mqtt/explorer/usePageVisible';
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
  /** The server of the MQTT device; null until one is chosen. */
  serverId: number | null;
  children: ReactNode;
}

/**
 * Listens to all messages of the MQTT device's server while the form is open and the tab is shown, so its fields can
 * suggest topics, paths and values. One subscription, however many fields there are; a new one when the server changes.
 */
export function LiveSamplesProvider({ serverId, children }: Readonly<LiveSamplesProviderProps>) {
  const { hasPermission } = useAuth();
  const canListen = hasPermission(MQTT_EXPLORER_PERMISSION);
  const isVisible = usePageVisible();
  const [store] = useState(() => new LiveSamplesStore());
  const [paused, setPausedIds] = useState(NONE);
  const [unavailable, setUnavailableIds] = useState(NONE);
  const [attempts, setAttempts] = useState<ReadonlyMap<number, number>>(new Map());

  const onWorking = useCallback((id: number) => setUnavailableIds((ids) => withOne(ids, id, false)), []);
  const onUnavailable = useCallback((id: number) => setUnavailableIds((ids) => withOne(ids, id, true)), []);
  const value = useMemo(
    () => ({
      serverId,
      store,
      statusOf: (id: number): ListeningStatus => {
        if (!canListen) return 'off';
        if (paused.has(id)) return 'paused';
        return unavailable.has(id) ? 'unavailable' : 'listening';
      },
      setPaused: (id: number, isPaused: boolean) => setPausedIds((ids) => withOne(ids, id, isPaused)),
      retry: (id: number) => setAttempts((all) => new Map(all).set(id, (all.get(id) ?? 0) + 1)),
    }),
    [serverId, store, canListen, paused, unavailable],
  );

  return (
    <LiveSamplesContext value={value}>
      {canListen && serverId !== null && (
        <ServerListener
          // Another server or another attempt is a new subscription.
          key={`${serverId}:${attempts.get(serverId) ?? 0}`}
          serverId={serverId}
          enabled={isVisible && !paused.has(serverId)}
          store={store}
          onWorking={onWorking}
          onUnavailable={onUnavailable}
        />
      )}
      {children}
    </LiveSamplesContext>
  );
}
