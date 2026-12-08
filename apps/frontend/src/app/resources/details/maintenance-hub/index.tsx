import { ModuleLicenseGate } from '../../../../components/licenseRefusal/ModuleLicenseGate';
import { MaintenanceHub } from './MaintenanceHub';

/**
 * `/resources/:id/maintenance`, below the resource's own header. Without the `maintenance` module it explains why
 * instead, and polls no maintenance.
 */
export function MaintenanceHubPage() {
  return (
    <ModuleLicenseGate module="maintenance">
      <MaintenanceHub />
    </ModuleLicenseGate>
  );
}
