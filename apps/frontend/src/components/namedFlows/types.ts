/** A named flow as the lists and the editor header show it: a resource's flow or a global flow. */
export interface NamedFlow {
  id: number;
  name: string;
  description: string | null;
  enabled: boolean;
}

export type ListedFlow = NamedFlow & { nodeCount: number };

export interface FlowDetails {
  name: string;
  description: string | null;
}

export const FLOW_NAME_MAX_LENGTH = 200;
export const FLOW_DESCRIPTION_MAX_LENGTH = 2000;
