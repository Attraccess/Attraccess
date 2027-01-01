import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchMachineView } from '../api';
import { usePrinterLive, whileStarting } from '../shared/usePrinterLive';

export const machineViewKey = (resourceId: number) => ['printers', 'machine', resourceId] as const;

/** The printer of a machine as the person may see it, kept up to date while it is shown. */
export function useMachineView(resourceId: number) {
  const client = useQueryClient();
  const [interval, setInterval] = useState<number | false>(false);
  const {
    data: view,
    error,
    isLoading,
  } = useQuery({
    queryKey: machineViewKey(resourceId),
    queryFn: () => fetchMachineView(resourceId),
    refetchInterval: ({ state }) => interval || whileStarting(state.data),
  });
  const fallback = usePrinterLive(view?.printerId, machineViewKey(resourceId));
  if (fallback !== interval) setInterval(fallback);
  const reload = () => client.invalidateQueries({ queryKey: machineViewKey(resourceId) });
  return { view, error, isLoading, reload };
}
