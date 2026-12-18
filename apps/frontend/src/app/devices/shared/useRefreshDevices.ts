import {
  useHttpDevicesGetAllKey,
  useHttpDevicesGetOneByIdKey,
  useMqttDevicesGetAllKey,
  useMqttDevicesGetOneByIdKey,
  useDevicesGetAllKey,
  useDevicesGetOneKey,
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
