import { needsAdminPassword } from '../api';
import { DiagnosticsPanel } from '../devices/info/DiagnosticsPanel';
import { LockedNotice } from './LockedNotice';
import { WithShellyDevice } from './WithShellyDevice';

/** Tab "Diagnostics": what the device reports about itself (name, network, output). */
export function DiagnosticsTab({ deviceId }: { deviceId: string }) {
  return (
    <WithShellyDevice deviceId={deviceId}>
      {(device, reload) =>
        needsAdminPassword(device) ? (
          <LockedNotice />
        ) : (
          <DiagnosticsPanel device={device} onFailed={() => void reload()} />
        )
      }
    </WithShellyDevice>
  );
}
