import type { ReactNode } from 'react';
import { FabricSetupProvider } from './fabric-setup/FabricSetupProvider';
import { MatterConnectionProvider } from './MatterConnectionContext';
import { useMatterPermissions } from './permissions';
import { useMatterPage } from './useMatterPage';

/**
 * The connection status (polled) and the fabric readiness for what is inside: the plugin's section under Settings and
 * the add flow. One poll per scope, not one per tab. `settingsActive`: a tab that edits the connection settings is open
 * (they are polled then). `pollFabric` is off where the fabric card polls the fabric status itself.
 */
export function MatterConnectionScope({
  settingsActive,
  pollFabric,
  children,
}: Readonly<{ settingsActive: boolean; pollFabric: boolean; children: ReactNode }>) {
  const permissions = useMatterPermissions();
  const connection = useMatterPage(permissions, settingsActive);
  return (
    <MatterConnectionProvider value={connection}>
      <FabricSetupProvider permissions={permissions} polling={pollFabric}>
        {children}
      </FabricSetupProvider>
    </MatterConnectionProvider>
  );
}
