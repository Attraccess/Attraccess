import { UseDevicesGetOneKeyFn, useDevicesGetOne, type DeviceDetailsDto } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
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

/** An open page asks for the device again at most this often because of what it reports. */
export const ATTENTION_REFRESH_MS = 5_000;

type ValuesUpdate = Extract<DeviceLiveUpdate, { eventType: 'values' }>;

/** Whether the server says something else than the loaded device: another name, value or health. */
const isNews = (device: DeviceDetailsDto, { name, health, readings }: ValuesUpdate) =>
  (name !== undefined && name !== device.name) ||
  device.health.state !== health.state ||
  device.health.reason !== health.reason ||
  readings.some(({ part, state, reading }) => {
    const known = device.parts.find(({ key }) => key === part)?.states.find(({ key }) => key === state)?.reading;
    return known !== undefined && known.value !== reading.value;
  });

/** Whether the server has a value the loaded device has no place for: a device just added tells its parts late. */
const hasUnknownState = (device: DeviceDetailsDto, { readings }: ValuesUpdate) =>
  readings.some(
    ({ part, state }) => !device.parts.find(({ key }) => key === part)?.states.some(({ key }) => key === state),
  );

/** Values, health and what needs attention, pushed by the server and put into the loaded device. */
const withValues = (device: DeviceDetailsDto, update: ValuesUpdate) => {
  const readings = new Map(update.readings.map(({ part, state, reading }) => [`${part}/${state}`, reading]));
  return {
    ...device,
    health: update.health as DeviceDetailsDto['health'],
    attention: update.attention ?? device.attention,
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
 * device at once, events are kept for the page. A live update carries attention notes only when the provider described the
 * device anew. Others (such as a low battery) may follow from a value, so news also has the device asked again, a few
 * seconds later. A value of a part the page does not know has it asked at once. The device is asked again every few
 * seconds while live updates are not connected; a hidden browser tab neither observes the device nor asks.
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
  const refresh = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Asked at once only the first time: the answer may still lack the part, and the next updates must not hurry it.
  const hasAskedForParts = useRef(false);
  useEffect(
    () => () => {
      clearTimeout(refresh.current);
      refresh.current = undefined;
      hasAskedForParts.current = false;
    },
    [target],
  );

  const query = useDevicesGetOne({ path: { provider, deviceId } }, undefined, {
    refetchInterval: (current) => (isLiveRef.current ? false : refreshInterval(current)),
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
      const queryKey = UseDevicesGetOneKeyFn({ path: { provider, deviceId } });
      const loaded = queryClient.getQueryData<DeviceDetailsDto>(queryKey);
      if (!loaded) return;
      queryClient.setQueryData<DeviceDetailsDto>(queryKey, withValues(loaded, update));
      const askAgain = () => void queryClient.invalidateQueries({ queryKey, exact: true });
      const isIncomplete = hasUnknownState(loaded, update);
      if (isIncomplete && !hasAskedForParts.current) askAgain();
      hasAskedForParts.current = isIncomplete;
      if (!isIncomplete && !isNews(loaded, update)) return;
      refresh.current ??= setTimeout(() => {
        refresh.current = undefined;
        askAgain();
      }, ATTENTION_REFRESH_MS);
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
