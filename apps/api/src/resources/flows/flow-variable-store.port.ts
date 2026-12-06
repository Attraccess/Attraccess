import type {
  FlowVariableRecord,
  ResourceFlowVariableScope,
  ResourceFlowVariableValueType,
} from '@attraccess/application-models';

export const FLOW_VARIABLE_STORE = Symbol.for('attraccess.flows.variable-store');

/** Who owns a variable: only the id its scope uses is set, the other is null. */
export interface FlowVariableOwner {
  /** The owning resource of a resource-scoped variable. */
  resourceId: number | null;
  /** The owning flow of a flow-scoped variable. */
  flowId: number | null;
}

export interface FlowVariableKey extends FlowVariableOwner {
  scope: ResourceFlowVariableScope;
  key: string;
}

/** Variables of flows: global ones, those of one resource and those of one flow. */
export interface FlowVariableStore {
  find(key: FlowVariableKey): Promise<FlowVariableRecord | null>;
  findMany(scope: ResourceFlowVariableScope, owner: FlowVariableOwner, keys: string[]): Promise<FlowVariableRecord[]>;
  /** Every global variable plus those of the resource and of the flow (each when one is given). */
  findVisibleTo(owner: FlowVariableOwner): Promise<FlowVariableRecord[]>;
  /** Global variables first, then the resource's, then the flow's, each ordered by key. */
  list(owner: FlowVariableOwner): Promise<FlowVariableRecord[]>;
  /** Inserts or updates the variable; `existing` is the row read before. */
  save(
    key: FlowVariableKey,
    serializedValue: string,
    valueType: ResourceFlowVariableValueType,
    existing: FlowVariableRecord | null,
  ): Promise<FlowVariableRecord>;
  /** True when a row was deleted. */
  delete(key: FlowVariableKey): Promise<boolean>;
}
