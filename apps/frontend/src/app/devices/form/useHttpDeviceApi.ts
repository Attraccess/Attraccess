import {
  useHttpDevicesCreateOne,
  useHttpDevicesTestAction,
  useHttpDevicesTestConnection,
  useHttpDevicesTestState,
  useHttpDevicesUpdateOne,
} from '@attraccess/react-query-client';
import type { DeviceKindApi } from './deviceKindApi';

/** The routes of HTTP devices, for HttpDeviceForm. */
export function useHttpDeviceApi(): DeviceKindApi {
  const create = useHttpDevicesCreateOne();
  const update = useHttpDevicesUpdateOne();
  const connection = useHttpDevicesTestConnection();
  const state = useHttpDevicesTestState();
  const action = useHttpDevicesTestAction();
  return {
    save: (deviceId, body) =>
      deviceId === undefined ? create.mutateAsync({ body }) : update.mutateAsync({ path: { id: deviceId }, body }),
    isSaving: create.isPending || update.isPending,
    testConnection: (trial, connectionId = '') => connection.mutateAsync({ body: { ...trial, connectionId } }),
    testState: (trial) => state.mutateAsync({ body: trial }),
    testAction: (trial) => action.mutateAsync({ body: trial }),
  };
}
