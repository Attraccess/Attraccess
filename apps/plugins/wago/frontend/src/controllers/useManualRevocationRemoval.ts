import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useState } from 'react';
import { useConfirmManualRevocationMutation, useControllerRemovalQuery } from '../api/queries';

/**
 * The removal dialogs of the controller details drawer: whether the broker credentials must be revoked by hand, the
 * "I revoked the credentials" ticks of the Remove and Force delete dialogs, and the confirmed removal. It only reads
 * the removal info; `ManualRevocationConfirmation` fetches it when a dialog opens.
 */
export function useManualRevocationRemoval(controllerId: number | null) {
  const removal = useControllerRemovalQuery(controllerId, { enabled: false });
  const confirmMutation = useConfirmManualRevocationMutation();
  const [revoked, setRevoked] = useState({ remove: false, force: false });
  const setTick = (force: boolean, value: boolean) =>
    setRevoked((current) =>
      current[force ? 'force' : 'remove'] === value ? current : { ...current, [force ? 'force' : 'remove']: value },
    );
  return {
    required: removal.data?.manualRevocationRequired === true,
    isRevoked: (force: boolean) => revoked[force ? 'force' : 'remove'],
    setRevoked: setTick,
    /** Confirms exactly the credentials the dialog listed. */
    confirmRemoval: (id: number, force: boolean) =>
      confirmMutation.mutateAsync({ id, force, credentials: removal.data?.credentials ?? [] }),
    /**
     * A 409 can mean the credentials needing manual revocation changed (a provider went away or came back): look
     * again so the dialog shows the current list, and ask for the confirmation again.
     */
    refetchAfter: (error: unknown) => {
      if (!(error instanceof PluginApiError && error.status === 409)) return;
      setRevoked({ remove: false, force: false });
      void removal.refetch();
    },
  };
}
