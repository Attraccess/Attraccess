import { MatterConnectionScope } from '../MatterConnectionScope';
import { MatterDegradedBanner } from '../MatterDegradedBanner';
import { useMatterPermissions } from '../permissions';
import { CommissioningTab } from '../tabs/CommissioningTab';

/**
 * "Matter device" in the host's add page: the commissioning flow (setup code or QR, network or Bluetooth, naming) under
 * the connection banner. The host keeps this mounted for the whole add, so the flow's state survives every step; it
 * opens the device's page through `onAdded`. Leaving without a device is the code step's Cancel (`onCancel`) or the
 * host's "← Add device"; a failure that may have added the device after all leads to the Matter device list instead.
 */
export function AddMatterDevice({
  onAdded,
  onCancel,
}: Readonly<{ onAdded: (nodeId: string) => void; onCancel: () => void }>) {
  const permissions = useMatterPermissions();
  return (
    <MatterConnectionScope settingsActive={false} pollFabric>
      <div className="mt:flex mt:min-w-0 mt:flex-col mt:gap-4" data-cy="matter-page">
        <MatterDegradedBanner permissions={permissions} onInfrastructure={false} />
        <CommissioningTab onAdded={onAdded} onCancel={onCancel} />
      </div>
    </MatterConnectionScope>
  );
}
