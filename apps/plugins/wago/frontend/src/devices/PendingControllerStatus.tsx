import type { CommissioningSession, WagoController } from '../api/client';
import { ControllerStatus } from '../controllers/ControllerStatus';
import { useRuntimeStatus } from '../runtime/useRuntimeStatus';

/** The status of a controller that is not enrolled yet, with the managed access of its setup where there is one. */
export function PendingControllerStatus({
  controller,
  session,
}: {
  controller: WagoController;
  session: CommissioningSession | null;
}) {
  const query = useRuntimeStatus(session?.managedAccessAvailable ? { session } : null);
  return (
    <ControllerStatus
      controller={controller}
      session={session}
      status={query.isError ? undefined : query.data}
      unavailable={query.isError}
    />
  );
}
