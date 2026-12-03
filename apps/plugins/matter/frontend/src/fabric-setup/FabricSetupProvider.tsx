import { useMemo, useState, type ReactNode } from 'react';
import { useMatterConnection } from '../MatterConnectionContext';
import type { MatterPermissions } from '../permissions';
import { FabricSetupContextProvider } from './FabricSetupContext';
import { FabricSetupDialog } from './FabricSetupDialog';
import { useFabricReadiness } from './useFabricReadiness';

/**
 * Loads the fabric readiness once for the whole Matter page and owns the setup dialog, so the banner and the
 * Commissioning tab open it in place: the user never leaves the tab they are on, and the readiness updates from the
 * status the dialog's action returned.
 */
export function FabricSetupProvider({
  permissions,
  children,
}: Readonly<{ permissions: MatterPermissions; children: ReactNode }>) {
  const { status } = useMatterConnection();
  const readiness = useFabricReadiness(permissions, status);
  const [open, setOpen] = useState(false);
  const value = useMemo(() => ({ ...readiness, openSetup: () => setOpen(true) }), [readiness]);
  return (
    <FabricSetupContextProvider value={value}>
      {children}
      {open && permissions.canManage && (
        <FabricSetupDialog onClose={() => setOpen(false)} onSettled={readiness.adopt} />
      )}
    </FabricSetupContextProvider>
  );
}
