import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useState } from 'react';
import type { ControllerRemovalInfo } from '../api/client';
import { useConfirmManualRevocationMutation, useControllerRemovalQuery } from '../api/queries';

type Credentials = ControllerRemovalInfo['credentials'];
/** A tick confirms the list it was given, never a list that arrived later. */
type Tick = { key: string; credentials: Credentials } | null;

const listKey = (credentials: Credentials = []) =>
  credentials
    .map((credential) => `${credential.mqttServerId}:${credential.username}`)
    .sort()
    .join('\n');

/**
 * The removal dialogs of the controller details drawer: whether the broker credentials must be revoked by hand, the
 * "I revoked the credentials" ticks of the Remove and Force delete dialogs, and the confirmed removal. It only reads
 * the removal info; `ManualRevocationConfirmation` fetches it when a dialog opens. A tick counts only while the
 * listed credentials are the ones that were ticked, so a list that changes (a refetch) shows the box unticked again.
 */
export function useManualRevocationRemoval(controllerId: number | null) {
  const removal = useControllerRemovalQuery(controllerId, { enabled: false });
  const confirmMutation = useConfirmManualRevocationMutation();
  const [ticks, setTicks] = useState<{ remove: Tick; force: Tick }>({ remove: null, force: null });
  const current = removal.data?.credentials ?? [];
  const tickFor = (force: boolean) => {
    const tick = ticks[force ? 'force' : 'remove'];
    return tick && tick.key === listKey(current) ? tick : null;
  };
  return {
    required: removal.data?.manualRevocationRequired === true,
    isRevoked: (force: boolean) => tickFor(force) !== null,
    setRevoked: (force: boolean, value: boolean) => {
      const slot = force ? 'force' : 'remove';
      const next = value ? { key: listKey(current), credentials: current } : null;
      setTicks((ticked) => (ticked[slot]?.key === next?.key ? ticked : { ...ticked, [slot]: next }));
    },
    /**
     * Removes the controller: through the confirmation route (confirming exactly the credentials that were listed
     * when the box was ticked) when manual revocation is required, otherwise through the plain removal.
     */
    submit: async (id: number, force: boolean, plainRemoval: (id: number, force: boolean) => Promise<unknown>) => {
      if (removal.data?.manualRevocationRequired !== true) return plainRemoval(id, force);
      return confirmMutation.mutateAsync({ id, force, credentials: tickFor(force)?.credentials ?? [] });
    },
    /**
     * A 409 can mean the credentials needing manual revocation changed (a provider went away or came back): look
     * again so the dialog shows the current list, and ask for the confirmation again.
     */
    refetchAfter: (error: unknown) => {
      if (!(error instanceof PluginApiError && error.status === 409)) return;
      setTicks({ remove: null, force: null });
      void removal.refetch();
    },
  };
}
