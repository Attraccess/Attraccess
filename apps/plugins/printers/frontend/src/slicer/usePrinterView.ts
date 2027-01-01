// The printer as the person may see and use it on its resource, kept up to date. Used by ProjectEditor.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchMachineView } from '../api';
import { machineViewKey } from '../machine/useMachineView';
import { usePrinterLive, whileStarting } from '../shared/usePrinterLive';

/** Null `view`: the person may not see it; undefined: not known yet. */
export function usePrinterView(printerId: number, resourceId: number | null) {
  const [interval, setInterval] = useState<number | false>(false);
  const key = machineViewKey(resourceId ?? 0);
  const { data, error, refetch } = useQuery({
    queryKey: key,
    queryFn: () => fetchMachineView(resourceId as number),
    enabled: resourceId !== null,
    refetchInterval: ({ state }) => interval || whileStarting(state.data),
  });
  const fallback = usePrinterLive(resourceId === null ? undefined : printerId, key);
  if (fallback !== interval) setInterval(fallback);
  return { view: data, error: data === undefined ? error : null, refresh: () => refetch() };
}
