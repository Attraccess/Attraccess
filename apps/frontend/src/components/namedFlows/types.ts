import type { StoppedFlowDto } from '@attraccess/react-query-client';

/** A named flow as the lists and the editor header show it: a resource's flow or a global flow. */
export interface NamedFlow {
  id: number;
  name: string;
  description: string | null;
  enabled: boolean;
  /** Set while the flow is stopped until somebody repairs it. */
  stopped: StoppedFlowDto | null;
}

export type ListedFlow = NamedFlow & { nodeCount: number };

export interface FlowDetails {
  name: string;
  description: string | null;
}

export const FLOW_NAME_MAX_LENGTH = 200;
export const FLOW_DESCRIPTION_MAX_LENGTH = 2000;
