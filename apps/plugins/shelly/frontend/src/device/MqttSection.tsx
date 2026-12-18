import { needsAdminPassword } from '../api';
import { MqttConfigPanel } from '../devices/mqtt/MqttConfigPanel';
import { LockedNotice } from './LockedNotice';
import { WithShellyDevice } from './WithShellyDevice';

/** Settings section "MQTT": the device's broker settings. */
export function MqttSection({ deviceId }: { deviceId: string }) {
  return (
    <WithShellyDevice deviceId={deviceId}>
      {(device, reload) =>
        needsAdminPassword(device) ? (
          <LockedNotice />
        ) : (
          <MqttConfigPanel device={device} onFailed={() => void reload()} />
        )
      }
    </WithShellyDevice>
  );
}
