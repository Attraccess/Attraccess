import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useState } from 'react';
import { useConfirmManualRevocationMutation, useControllerRemovalQuery } from '../api/queries';

/**
 * The removal dialogs of the controller details drawer: whether the broker credentials must be revoked by hand, the
 * "I revoked the credentials" ticks of the Remove and Force delete dialogs, and the confirmed removal.
 */
export function useManualRevocationRemoval(controllerId: number | null) {
  const removal = useControllerRemovalQuery(controllerId);
  const confirmMutation = useConfirmManualRevocationMutation();
  const [revoked, setRevoked] = useState({ remove: false, force: false });
  return {
    required: removal.data?.manualRevocationRequired === true,
    isRevoked: (force: boolean) => revoked[force ? 'force' : 'remove'],
    setRevoked: (force: boolean, value: boolean) =>
      setRevoked((current) => ({ ...current, [force ? 'force' : 'remove']: value })),
    confirmRemoval: (id: number, force: boolean) => confirmMutation.mutateAsync({ id, force }),
    /** A refused plain removal can mean the provider went away meanwhile: look again so the checkbox appears. */
    refetchAfter: (error: unknown) => {
      if (error instanceof PluginApiError && error.status === 409) void removal.refetch();
    },
  };
}
