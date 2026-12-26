import { useListCompanionDevices, type CompanionDevice } from '@attraccess/react-query-client';
import { useState } from 'react';

const POLL_MS = 5_000;

const highestId = (pcs: readonly CompanionDevice[]) => Math.max(0, ...pcs.map(({ id }) => id));

/** The PCs that registered since the caller was shown, newest first. IDs only grow, so a higher one is a new PC. */
export function useNewCompanionPcs(): { pcs: CompanionDevice[]; hasError: boolean } {
  // Nothing is kept or taken from the cache: an old list would make PCs look new that were there before.
  const { data, isFetchedAfterMount, isError } = useListCompanionDevices({}, undefined, {
    refetchInterval: POLL_MS,
    refetchOnMount: 'always',
    gcTime: 0,
  });
  const [lastKnownId, setLastKnownId] = useState<number | null>(null);
  if (lastKnownId === null && data && isFetchedAfterMount) setLastKnownId(highestId(data));

  const pcs = lastKnownId === null ? [] : (data ?? []).filter(({ id }) => id > lastKnownId);
  return { pcs: pcs.sort((a, b) => b.id - a.id), hasError: isError };
}
