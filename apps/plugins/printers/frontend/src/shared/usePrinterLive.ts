// Reads of one printer refetch when the backend says it changed; while live updates are away they are polled.
import { useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { usePluginLiveUpdates } from '@attraccess/plugins-frontend-sdk';

export const FALLBACK_POLL_MS = 10_000;

/** Nobody says so when a start the printer never confirmed is given up: such a read is repeated until then. */
export const whileStarting = (view: { starting: unknown } | null | undefined): number | false =>
  view?.starting ? FALLBACK_POLL_MS : false;

/** Returns the `refetchInterval` for the reads of `queryKey`. */
export function usePrinterLive(printerId: number | undefined, queryKey: QueryKey): number | false {
  const client = useQueryClient();
  const [unavailable, setUnavailable] = useState(false);
  const refresh = () => {
    setUnavailable(false);
    void client.invalidateQueries({ queryKey });
  };
  usePluginLiveUpdates({
    plugin: 'printers',
    topic: 'printer',
    identifier: printerId === undefined ? undefined : String(printerId),
    enabled: printerId !== undefined,
    onUpdate: refresh,
    onReconnect: refresh,
    onUnavailable: () => setUnavailable(true),
  });
  return unavailable ? FALLBACK_POLL_MS : false;
}
