// Settings section "Connection": where the plugin reaches the device, how it is protected and the last probe.
import { ConnectionDetails } from './ConnectionDetails';
import { WithShellyDevice } from './WithShellyDevice';

export function ConnectionSection({ deviceId }: { deviceId: string }) {
  return (
    <WithShellyDevice deviceId={deviceId}>
      {(device, reload) => <ConnectionDetails device={device} reload={reload} />}
    </WithShellyDevice>
  );
}
