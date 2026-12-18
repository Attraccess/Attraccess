import {
  useHttpDevicesCreateOne,
  useHttpDevicesTestAction,
  useHttpDevicesTestConnection,
  useHttpDevicesTestState,
  useHttpDevicesUpdateOne,
  useMqttDevicesCreateOne,
  useMqttDevicesTestAction,
  useMqttDevicesTestConnection,
  useMqttDevicesTestState,
  useMqttDevicesUpdateOne,
} from '@attraccess/react-query-client';
import type { CustomDeviceProviderKey } from '@attraccess/application-models';

/** The calls of the API for devices of one kind: HTTP and MQTT devices have routes of their own. */
export function useDeviceKindApi(kind: CustomDeviceProviderKey) {
  const http = {
    create: useHttpDevicesCreateOne(),
    update: useHttpDevicesUpdateOne(),
    testConnection: useHttpDevicesTestConnection(),
    testState: useHttpDevicesTestState(),
    testAction: useHttpDevicesTestAction(),
  };
  const mqtt = {
    create: useMqttDevicesCreateOne(),
    update: useMqttDevicesUpdateOne(),
    testConnection: useMqttDevicesTestConnection(),
    testState: useMqttDevicesTestState(),
    testAction: useMqttDevicesTestAction(),
  };
  return kind === 'mqtt' ? mqtt : http;
}
