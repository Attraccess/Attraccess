import { useCallback, useState } from 'react';
import type { EndpointStateResponse } from './api';

export interface EndpointStates {
  /** The last state each endpoint card loaded, by endpoint record ID. */
  states: ReadonlyMap<string, EndpointStateResponse>;
  report: (endpointRef: string, state: EndpointStateResponse) => void;
}

/** Endpoint state as each card's StateEntries loaded it, shared with DiagnosticsSection (EndpointProvenance). */
export function useEndpointStates(): EndpointStates {
  const [states, setStates] = useState<ReadonlyMap<string, EndpointStateResponse>>(() => new Map());
  const report = useCallback((endpointRef: string, state: EndpointStateResponse) => {
    setStates((previous) =>
      previous.get(endpointRef) === state ? previous : new Map(previous).set(endpointRef, state),
    );
  }, []);
  return { states, report };
}
