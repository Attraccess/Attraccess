import { needsAdminPassword } from '../api';
import { FirmwarePanel } from '../devices/firmware/FirmwarePanel';
import { LockedNotice } from './LockedNotice';
import { WithShellyDevice } from './WithShellyDevice';

/** Tab "Firmware": installed and available firmware, and the update. */
export function FirmwareTab({ deviceId }: { deviceId: string }) {
  return (
    <WithShellyDevice deviceId={deviceId}>
      {(device, reload) =>
        needsAdminPassword(device) ? (
          <LockedNotice />
        ) : (
          <FirmwarePanel device={device} onUpdated={() => undefined} onFailed={() => void reload()} />
        )
      }
    </WithShellyDevice>
  );
}
