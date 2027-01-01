import { useQuery } from '@tanstack/react-query';
import { useWagoLiveQuery } from '../api/live-updates';
import { getRuntimeUpdateStatus, type WagoController } from '../api/client';

export function useRuntimeStatus(controller: WagoController | null) {
  const controllerId = controller?.id ?? null;
  useWagoLiveQuery(['wago', 'runtime-update', controllerId], 'runtime-update', String(controllerId), !!controller);
  return useQuery({
    queryKey: ['wago', 'runtime-update', controllerId],
    queryFn: () =>
      controllerId === null
        ? Promise.reject(new Error('No controller selected'))
        : getRuntimeUpdateStatus(controllerId),
    enabled: !!controller,
    staleTime: 4000,
    retry: false,
  });
}
