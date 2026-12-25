import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { listBridges } from '../api';

export const BRIDGES_KEY = ['zigbee2mqtt', 'bridges'] as const;

/** The connections and how they are, kept current. Shared by the Settings section and the add page. */
export function useBridges() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: BRIDGES_KEY, queryFn: listBridges, refetchInterval: 3_000 });
  const reload = useCallback(() => queryClient.invalidateQueries({ queryKey: BRIDGES_KEY }), [queryClient]);
  return { bridges: query.data, error: query.error?.message ?? null, reload };
}
