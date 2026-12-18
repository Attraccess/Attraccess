import {
  useMqttDevicesCreateOne,
  useMqttDevicesTestAction,
  useMqttDevicesTestConnection,
  useMqttDevicesTestState,
  useMqttDevicesUpdateOne,
} from '@attraccess/react-query-client';
import type { DeviceKindApi } from './deviceKindApi';

/** The routes of MQTT devices, for MqttDeviceForm. The connection test tries the server of the definition. */
export function useMqttDeviceApi(): DeviceKindApi {
  const create = useMqttDevicesCreateOne();
  const update = useMqttDevicesUpdateOne();
  const connection = useMqttDevicesTestConnection();
  const state = useMqttDevicesTestState();
  const action = useMqttDevicesTestAction();
  return {
    save: (deviceId, body) =>
      deviceId === undefined ? create.mutateAsync({ body }) : update.mutateAsync({ path: { id: deviceId }, body }),
    isSaving: create.isPending || update.isPending,
    testConnection: (trial) => connection.mutateAsync({ body: trial }),
    testState: (trial) => state.mutateAsync({ body: trial }),
    testAction: (trial) => action.mutateAsync({ body: trial }),
  };
}
