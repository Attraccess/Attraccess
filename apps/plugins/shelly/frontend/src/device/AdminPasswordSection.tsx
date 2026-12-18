import { needsAdminPassword } from '../api';
import { AdminPasswordForm } from './AdminPasswordForm';
import { StoreAdminPasswordForm } from './StoreAdminPasswordForm';
import { WithShellyDevice } from './WithShellyDevice';

/** Settings section "Admin password": store the one the device has, or set a new one. */
export function AdminPasswordSection({ deviceId, onSaved }: { deviceId: string; onSaved: () => void }) {
  return (
    <WithShellyDevice deviceId={deviceId}>
      {(device, reload) => {
        const changed = () => {
          void reload();
          onSaved();
        };
        return needsAdminPassword(device) ? (
          <StoreAdminPasswordForm device={device} onStored={changed} />
        ) : (
          <AdminPasswordForm device={device} onSaved={changed} />
        );
      }}
    </WithShellyDevice>
  );
}
