import type { FlowEdgeRecord, FlowNodeRecord, FlowResourceRecord } from '@attraccess/application-models';
import type { TransactionContext } from '../../database/transaction-context';

export const FLOW_TRIGGER_STORE = Symbol.for('attraccess.flows.trigger-store');

/** The handle a node continues on when its result names none; edges stored without a handle belong to it too. */
export const DEFAULT_OUTPUT_HANDLE = 'output';

/** A no-activity trigger node together with a machine that currently has an active session. */
export interface InactivityTarget {
  node: FlowNodeRecord;
  resourceId: number;
}

/**
 * What a flow run reads while it starts and walks the graph: trigger nodes, the edges leaving a node and the node
 * they lead to. A transaction context makes the reads part of the caller's transaction. Trigger and button lookups only
 * match nodes of enabled flows; "global" nodes are those of global flows, "resource" nodes those of resource flows.
 */
export interface FlowTriggerStore {
  /**
   * The edges leaving `node` on `outputHandle`, in its own flow. For `'output'` this includes older edges
   * stored without a handle (`sourceHandle` null), which are the node's default output.
   */
  findOutgoingEdges(
    node: FlowNodeRecord,
    outputHandle: string,
    context?: TransactionContext,
  ): Promise<FlowEdgeRecord[]>;

  /** A node of the same flow as `node`: edges never lead into another flow's nodes. */
  findNodeOnCanvasOf(
    node: FlowNodeRecord,
    nodeId: string,
    context?: TransactionContext,
  ): Promise<FlowNodeRecord | null>;

  /** Nodes of this type in every enabled flow. */
  findTriggerNodes(type: string, context?: TransactionContext): Promise<FlowNodeRecord[]>;

  /** The nodes of the resource's enabled flows plus the matching nodes of enabled global flows. */
  findTriggerNodesForResource(
    resourceId: number,
    type: string,
    context?: TransactionContext,
  ): Promise<FlowNodeRecord[]>;

  /**
   * Variable-changed trigger nodes of enabled flows: those of resource flows (only the one resource's when `resourceId`
   * is given) plus those of global flows.
   */
  findVariableTriggerNodes(resourceId: number | null): Promise<FlowNodeRecord[]>;

  /** A button node of one of the resource's enabled flows. */
  findButton(resourceId: number, buttonId: string): Promise<FlowNodeRecord | null>;

  /** One page of plugin trigger nodes of enabled flows ordered by id, after `afterNodeId`. */
  findPluginTriggerPage(type: string, afterNodeId: string | undefined, limit: number): Promise<FlowNodeRecord[]>;

  /** Every (no-activity node of an enabled flow, machine with an active session) pair. */
  findInactivityTargets(): Promise<InactivityTarget[]>;

  /** The resource a run acts on, or null when it no longer exists. */
  findResource(resourceId: number, context?: TransactionContext): Promise<FlowResourceRecord | null>;
}
