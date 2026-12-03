import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { FabricBackupStatus } from '../fabric-backup/api';
import { useMatterConnection } from '../MatterConnectionContext';
import type { MatterPermissions } from '../permissions';
import { FabricSetupContextProvider } from './FabricSetupContext';
import { FabricSetupDialog } from './FabricSetupDialog';
import { useFabricReadiness } from './useFabricReadiness';

/**
 * Loads the fabric readiness once for the whole Matter page and owns the setup dialog, so the banner and the
 * Commissioning tab open it in place: the user never leaves the tab they are on, and the readiness updates from the
 * status the dialog's action returned. `polling` is off on Infrastructure, whose fabric section polls the fabric status
 * itself and passes every status it loads to `adopt` (no second poll loop on that tab).
 */
export function FabricSetupProvider({
  permissions,
  polling,
  children,
}: Readonly<{ permissions: MatterPermissions; polling: boolean; children: ReactNode }>) {
  const { status } = useMatterConnection();
  const readiness = useFabricReadiness(permissions, status, polling);
  const [open, setOpen] = useState(false);
  const settled = useRef(false);
  const value = useMemo(
    () => ({
      ...readiness,
      openSetup: () => {
        settled.current = false;
        setOpen(true);
      },
    }),
    [readiness],
  );
  const settle = (next: FabricBackupStatus) => {
    settled.current = true;
    readiness.adopt(next);
  };
  const close = () => {
    setOpen(false);
    // Closed without an action (or after a failed one): another administrator may have acted meanwhile.
    if (!settled.current) void readiness.refresh();
  };
  return (
    <FabricSetupContextProvider value={value}>
      {children}
      {open && permissions.canManage && <FabricSetupDialog onClose={close} onSettled={settle} />}
    </FabricSetupContextProvider>
  );
}
