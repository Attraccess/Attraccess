import { useEffect, useRef } from 'react';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import { useStartSessionFlow } from '../../resources/usage/components/StartSessionControls/useStartSessionFlow';

/**
 * The start flow of the resource page for one machine of the list, without controls: each press of the row's Start
 * (counted in `presses`) starts once the machine's settings are loaded, and the flow's dialogs (estimate, forms, plugin
 * confirmation, balance notice) open over the dashboard. The widget mounts it on the first press and keeps it, apart
 * from the rows, so a dialog survives a list refresh that moves or drops its row. The server checks every start, so a
 * plugin's block or a setup that refuses starts ends in a toast that says why.
 */
export function RecentlyUsedStartFlow({
  resourceId,
  presses,
  onStartingChange,
  onStarted,
  onStartFailed,
}: Readonly<{
  resourceId: number;
  presses: number;
  /** True while the machine loads or the start request runs, for the row's button. */
  onStartingChange: (resourceId: number, isStarting: boolean) => void;
  onStarted: () => void;
  onStartFailed: () => void;
}>) {
  const flow = useStartSessionFlow(resourceId, { onStarted, onStartFailed, pollReadiness: false });
  const { resource, start } = flow;
  // The same query as the flow's: no request of its own. A machine that cannot be loaded (deleted meanwhile) refreshes
  // the list instead of starting, and is asked again, so the next press can start.
  const { isError, refetch } = useGetOneResourceById({ path: { id: resourceId } });

  const handled = useRef(0);
  useEffect(() => {
    if (handled.current === presses || (!resource && !isError)) return;
    handled.current = presses;
    if (resource) {
      start();
      return;
    }
    onStartFailed();
    void refetch();
  }, [presses, resource, isError, start, onStartFailed, refetch]);

  const isStarting = flow.isStarting || (!resource && !isError);
  useEffect(() => onStartingChange(resourceId, isStarting), [resourceId, isStarting, onStartingChange]);

  return flow.dialogs;
}
