import {
  useHttpDevicesGetAllKey,
  useHttpDevicesGetOneByIdKey,
  useMqttDevicesGetAllKey,
  useMqttDevicesGetOneByIdKey,
  useDevicesGetAllKey,
  useDevicesGetInterruptionKey,
  useDevicesGetOneKey,
  useDevicesGetReplacementKey,
  useDevicesGetMqttReplacementsKey,
  useResourceDevicesGetAllKey,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

const KEYS = [
  useHttpDevicesGetAllKey,
  useHttpDevicesGetOneByIdKey,
  useMqttDevicesGetAllKey,
  useMqttDevicesGetOneByIdKey,
  useDevicesGetAllKey,
  useDevicesGetOneKey,
  // Its actions decide what can be restored.
  useDevicesGetInterruptionKey,
  // What stands for a device changes with its settings, such as a link to a device of another provider.
  useDevicesGetReplacementKey,
  useDevicesGetMqttReplacementsKey,
  useResourceDevicesGetAllKey,
];

/** Asks again for everything that shows devices, after one was created, changed or deleted. */
export function useRefreshDevices() {
  const queryClient = useQueryClient();
  return useCallback(
    () => Promise.all(KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
    [queryClient],
  );
}
