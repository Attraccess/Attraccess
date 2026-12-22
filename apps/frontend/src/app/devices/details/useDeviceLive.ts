import { UseDevicesGetOneKeyFn, useDevicesGetOne, type DeviceDetailsDto } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { useLiveUpdates } from '../../../utils/live-updates';
import type { DeviceLiveUpdate } from '../../../utils/live-updates/types';
import { usePageVisible } from '../../mqtt/explorer/usePageVisible';
import { refreshInterval } from '../shared/refreshInterval';

export interface SeenEvent {
  part: string;
  event: string;
  data: Record<string, unknown>;
  observedAt: string;
  missed: boolean;
}

/** The events the page keeps. */
export const SEEN_EVENTS = 10;

/** How soon the device is asked again while its picture is being fetched; live updates do not carry it. */
const PICTURE_ASK_EVERY_MS = 2_000;

/** Values and health pushed by the server, put into the loaded device. */
const withValues = (device: DeviceDetailsDto, update: Extract<DeviceLiveUpdate, { eventType: 'values' }>) => {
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
};

/**
 * The device of the page and what it reports while the page is open and visible: values and health go into the loaded
 * device at once, events are kept for the page. The device is asked again every few seconds while live updates are not
 * connected, or while its picture is being fetched; a hidden browser tab neither observes the device nor asks.
 */
export function useDeviceLive(provider: string, deviceId: string) {
  const queryClient = useQueryClient();
  const isVisible = usePageVisible();
  const target = `${provider}/${deviceId}`;
  // Each kept for the device it belongs to, so another device on the same page starts with nothing.
  const [seen, setSeen] = useState<{ target: string; events: readonly SeenEvent[] }>({ target, events: [] });
  const [connectedTo, setConnectedTo] = useState<string | null>(null);
  // Read when the query sets its timer, after the render that changed it.
  const isLiveRef = useRef(false);

  const query = useDevicesGetOne({ path: { provider, deviceId } }, undefined, {
    refetchInterval: (current) => {
      if (current.state.data?.picture.pending) return PICTURE_ASK_EVERY_MS;
      return isLiveRef.current ? false : refreshInterval(current);
    },
    retry: (failures, failure) => !isNotFoundError(failure) && failures < 2,
  });
  const isGone = isNotFoundError(query.error);
  const isEnabled = Boolean(query.data) && !isGone && isVisible;
  // A subscription that stopped (a hidden tab) is not live again until the server answers the new one.
  const [wasEnabled, setWasEnabled] = useState(isEnabled);
  if (wasEnabled !== isEnabled) {
    setWasEnabled(isEnabled);
    if (!isEnabled) setConnectedTo(null);
  }

  const onUpdate = useCallback(
    (update: DeviceLiveUpdate) => {
      setConnectedTo(target);
      if (update.eventType === 'event') {
        const { part, event, data, observedAt, missed } = update;
        setSeen((before) => ({
          target,
          events: [{ part, event, data, observedAt, missed }, ...(before.target === target ? before.events : [])].slice(
            0,
            SEEN_EVENTS,
          ),
        }));
        return;
      }
      queryClient.setQueryData<DeviceDetailsDto>(
        UseDevicesGetOneKeyFn({ path: { provider, deviceId } }),
        (device) => device && withValues(device, update),
      );
    },
    [queryClient, provider, deviceId, target],
  );

  useLiveUpdates({
    topic: 'device',
    provider,
    deviceId,
    enabled: isEnabled,
    onUpdate,
    onReconnect: () => setConnectedTo(target),
    onUnavailable: () => setConnectedTo(null),
  });

  const isLive = isEnabled && connectedTo === target;
  isLiveRef.current = isLive;
  return { query, isGone, events: seen.target === target ? seen.events : [], isLive };
}
