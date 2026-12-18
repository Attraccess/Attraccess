import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { useHttpDevicesGetOneById, useMqttDevicesGetOneById } from '@attraccess/react-query-client';

/** A saved HTTP or MQTT device. Nothing is kept for the next visit: a form must not start from stale data. */
export function useDeviceKindDevice(kind: CustomDeviceProviderKey, deviceId: string) {
  const options = (isOfKind: boolean) => ({
    enabled: isOfKind,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: (failures: number) => failures < 2,
  });
  const http = useHttpDevicesGetOneById({ path: { id: deviceId } }, undefined, options(kind === 'http'));
  const mqtt = useMqttDevicesGetOneById({ path: { id: deviceId } }, undefined, options(kind === 'mqtt'));
  return kind === 'mqtt' ? mqtt : http;
}
