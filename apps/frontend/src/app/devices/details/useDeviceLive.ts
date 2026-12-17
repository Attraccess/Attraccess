import { UseDevicesGetOneKeyFn, type DeviceDetailsDto } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useLiveUpdates } from '../../../utils/live-updates';

export interface SeenEvent {
  part: string;
  event: string;
  data: Record<string, unknown>;
  observedAt: string;
  missed: boolean;
}

/** The events the page keeps. */
export const SEEN_EVENTS = 10;

/**
 * What the device reports while its page is open: values and health go into the loaded device at once, events are
 * kept for the page. Polling stays the fallback while this is not connected.
 */
export function useDeviceLive(provider: string, deviceId: string, isEnabled: boolean) {
  const queryClient = useQueryClient();
  const [events, setEvents] = useState<readonly SeenEvent[]>([]);
  const [isLive, setIsLive] = useState(false);

  const onUpdate = useCallback(
    (update: Parameters<NonNullable<Parameters<typeof useLiveUpdates<'device'>>[0]['onUpdate']>>[0]) => {
      setIsLive(true);
      if (update.eventType === 'event') {
        const { part, event, data, observedAt, missed } = update;
        setEvents((seen) => [{ part, event, data, observedAt, missed }, ...seen].slice(0, SEEN_EVENTS));
        return;
      }
      queryClient.setQueryData<DeviceDetailsDto>(UseDevicesGetOneKeyFn({ path: { provider, deviceId } }), (device) => {
        if (!device) return device;
        const readings = new Map(update.readings.map(({ part, state, reading }) => [`${part}/${state}`, reading]));
        return {
          ...device,
          health: update.health as DeviceDetailsDto['health'],
          parts: device.parts.map((part) => ({
            ...part,
            states: part.states.map((state) => ({
              ...state,
              reading: readings.get(`${part.key}/${state.key}`) ?? state.reading,
            })),
          })),
        };
      });
    },
    [queryClient, provider, deviceId],
  );

  useLiveUpdates({
    topic: 'device',
    provider,
    deviceId,
    enabled: isEnabled,
    onUpdate,
    onReconnect: () => setIsLive(true),
    onUnavailable: () => setIsLive(false),
  });

  return { events, isLive: isEnabled && isLive };
}
