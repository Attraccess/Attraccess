import { useCallback, useState } from 'react';
import type { FlowOwner } from '../flowOwner';

/** Which flows of the owner the log viewer shows. */
export type LogFlowFilter = { mode: 'this' } | { mode: 'all' } | { mode: 'choose'; flowIds: number[] };

const THIS_FLOW: LogFlowFilter = { mode: 'this' };

const storageKey = (owner: FlowOwner) =>
  `flowLogs.filter.${owner.kind === 'resource' ? `resource:${owner.resourceId}` : 'global'}`;

/** Anything that is not a valid stored choice falls back to the open flow. */
export function parseStoredFilter(raw: string | null): LogFlowFilter {
  try {
    const parsed = raw ? (JSON.parse(raw) as { mode?: unknown; flowIds?: unknown }) : null;
    if (parsed?.mode === 'all') return { mode: 'all' };
    if (parsed?.mode === 'choose' && Array.isArray(parsed.flowIds) && parsed.flowIds.every(Number.isInteger)) {
      return { mode: 'choose', flowIds: parsed.flowIds as number[] };
    }
  } catch {
    // Unreadable storage content: use the default.
  }
  return THIS_FLOW;
}

function readFilter(owner: FlowOwner): LogFlowFilter {
  try {
    return parseStoredFilter(localStorage.getItem(storageKey(owner)));
  } catch {
    return THIS_FLOW;
  }
}

/** The ids of the flows whose entries pass the filter; undefined when every flow does. */
export function flowIdsOfFilter(filter: LogFlowFilter, openFlowId: number): number[] | undefined {
  if (filter.mode === 'all') return undefined;
  return filter.mode === 'choose' ? filter.flowIds : [openFlowId];
}

/** The filter choice, remembered per browser and per owner (the resource, or the global flows). */
export function useLogFlowFilter(owner: FlowOwner) {
  const key = storageKey(owner);
  const [state, setState] = useState(() => ({ key, filter: readFilter(owner) }));
  const filter = state.key === key ? state.filter : readFilter(owner);

  const setFilter = useCallback(
    (next: LogFlowFilter) => {
      setState({ key, filter: next });
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Private mode or blocked storage: the choice only lasts for this visit.
      }
    },
    [key],
  );

  return { filter, setFilter };
}
