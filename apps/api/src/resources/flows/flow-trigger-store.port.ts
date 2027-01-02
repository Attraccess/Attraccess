import type { FlowEdgeRecord, FlowNodeRecord, FlowResourceRecord } from '@attraccess/application-models';
import type { TransactionContext } from '../../database/transaction-context';

export const FLOW_TRIGGER_STORE = Symbol.for('attraccess.flows.trigger-store');

/** The handle a node continues on when its result names none; edges stored without a handle belong to it too. */
export const DEFAULT_OUTPUT_HANDLE = 'output';

/** A "Receive from flow" node with the flow it is in; the flow may be switched off or paused. */
export interface LinkReceiver {
  node: FlowNodeRecord;
  /** `paused`: someone edits the flow (edit lease), so its saved version takes nothing in. */
  flow: { id: number; name: string; enabled: boolean; paused: boolean };
}

/** One receive node, or the receive nodes of a resource with this name. */
export type LinkReceiverSearch = { flowId: number; nodeId: string } | { resourceId: number; name: string };

/**
 * A button as the resource page and readers list it: the node without its test marking, and of its data only the
 * label (a test's canvas is not validated, and a press needs nothing else).
 */
export type FlowButton = Omit<FlowNodeRecord, 'data' | 'testRunId'> & { data: { label?: string } };

/** A no-activity trigger node together with a machine that currently has an active session. */
export interface InactivityTarget {
  node: FlowNodeRecord;
  resourceId: number;
  /** Someone edits the node's flow: it does not fire, but keeps its schedule. */
  paused?: boolean;
}

/** A saved heartbeat node of an enabled flow. */
export interface HeartbeatNode {
  node: FlowNodeRecord;
  /** Someone edits the node's flow: no beat gets through it. */
  paused: boolean;
}

/**
 * What a flow run reads while it starts and walks the graph: trigger nodes, the edges leaving a node and the node
 * they lead to. A transaction context makes the reads part of the caller's transaction. Trigger and button lookups only
 * match nodes of enabled flows that nobody edits (paused); "global" nodes are those of global flows, "resource" nodes
 * those of resource flows. They also return the nodes of an unsaved canvas a test in the editor waits with, marked with
 * `testRunId` (not `findInactivityTargets`, `findHeartbeatNodes` and `findPluginTriggerPage`; see
 * `findTestTriggerNodes`).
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

  /** One node by its ID, while its flow is enabled. */
  findTriggerNode(id: string): Promise<FlowNodeRecord | null>;

  /** The nodes of the resource's enabled flows plus the matching nodes of enabled global flows. */
  findTriggerNodesForResource(
    resourceId: number,
    type: string,
    context?: TransactionContext,
  ): Promise<FlowNodeRecord[]>;

  /**
   * Variable-changed trigger nodes of enabled flows: those of resource flows (only the one resource's when `resourceId`
   * is given) plus those of global flows. With `flowId` only the nodes of that flow.
   */
  findVariableTriggerNodes(resourceId: number | null, flowId?: number | null): Promise<FlowNodeRecord[]>;

  /**
   * The receive node `nodeId` of flow `flowId`, whether or not the flow is switched on or paused; null when there is
   * none.
   */
  findLinkReceiver(flowId: number, nodeId: string, context?: TransactionContext): Promise<LinkReceiver | null>;

  /** The receive nodes named `name` in all flows of the resource, switched on or not, paused or not. */
  findLinkReceiversByName(resourceId: number, name: string, context?: TransactionContext): Promise<LinkReceiver[]>;

  /** The names of the stopped flows that had such a receive node: they wait for their repair and have no nodes. */
  findStoppedReceivers(target: LinkReceiverSearch, context?: TransactionContext): Promise<string[]>;

  /** A button node of one of the resource's enabled flows, or of a test of one of its flows that waits. */
  findButton(resourceId: number, buttonId: string): Promise<FlowNodeRecord | null>;

  /**
   * The buttons {@link findButton} would press, for several resources: those of the enabled flows nobody edits, oldest
   * flow first, then those of the tests that wait (in place of their paused flow's).
   */
  findButtons(resourceIds: readonly number[]): Promise<FlowButton[]>;

  /** One page of plugin trigger nodes of enabled flows ordered by id, after `afterNodeId`. */
  findPluginTriggerPage(type: string, afterNodeId: string | undefined, limit: number): Promise<FlowNodeRecord[]>;

  /** The nodes of this type of the unsaved canvases that tests in the editor wait with. */
  findTestTriggerNodes(type: string): Promise<FlowNodeRecord[]>;

  /**
   * Every (no-activity node of an enabled flow, machine with an active session) pair; the pairs of paused flows are
   * marked `paused`.
   */
  findInactivityTargets(): Promise<InactivityTarget[]>;

  /** The heartbeat nodes of every enabled flow; those of paused flows are marked `paused`. */
  findHeartbeatNodes(): Promise<HeartbeatNode[]>;

  /** The resource a run acts on, or null when it no longer exists. */
  findResource(resourceId: number, context?: TransactionContext): Promise<FlowResourceRecord | null>;
}
