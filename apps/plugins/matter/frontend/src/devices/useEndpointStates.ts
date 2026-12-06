import { useCallback, useState } from 'react';
import type { EndpointStateView } from './api';

export interface EndpointStates {
  /** The last state each endpoint card loaded, by endpoint number. */
  states: ReadonlyMap<number, EndpointStateView>;
  report: (endpointId: number, state: EndpointStateView) => void;
}

/** Endpoint state as each card's StateEntries loaded it, shared with DiagnosticsSection (EndpointProvenance). */
export function useEndpointStates(): EndpointStates {
  const [states, setStates] = useState<ReadonlyMap<number, EndpointStateView>>(() => new Map());
  const report = useCallback((endpointId: number, state: EndpointStateView) => {
    setStates((previous) => (previous.get(endpointId) === state ? previous : new Map(previous).set(endpointId, state)));
  }, []);
  return { states, report };
}
