import { useHttpDevicesGetOneById } from '@attraccess/react-query-client';
import { HttpDeviceForm } from '../form/HttpDeviceForm';
import { httpDraftOf } from '../form/model/httpDraftOf';
import { DeviceDefinition } from './DeviceDefinition';
import { SAVED_DEVICE_QUERY } from './savedDeviceQuery';

interface HttpDeviceDefinitionProps {
  deviceId: string;
  onSaved: () => void;
}

/** The Settings tab of a saved HTTP device: General, Connection, States and Actions. */
export function HttpDeviceDefinition({ deviceId, onSaved }: Readonly<HttpDeviceDefinitionProps>) {
  const query = useHttpDevicesGetOneById({ path: { id: deviceId } }, undefined, SAVED_DEVICE_QUERY);
  return (
    <DeviceDefinition query={query} onSaved={onSaved}>
      {(device, saved) => (
        <HttpDeviceForm deviceId={device.id} initialDraft={httpDraftOf({ ...device, isSaved: true })} onSaved={saved} />
      )}
    </DeviceDefinition>
  );
}
