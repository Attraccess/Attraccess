import type {
  FlowCanvasInput,
  FlowEdgeRecord,
  FlowEditorMode,
  FlowNodeRecord,
  FlowRecord,
  ResourceFlowNodeType,
  StoppedFlowRecord,
} from '@attraccess/application-models';
import type { AuditEvent } from '../../audit/recorder/audit-event';
import type { TransactionScope } from '../../database/unit-of-work';

export const FLOW_GRAPH_STORE = Symbol.for('attraccess.flows.graph-store');

/** The nodes and edges of one flow: one of a resource's flows or a global flow. */
export interface FlowCanvas {
  nodes: FlowNodeRecord[];
  edges: FlowEdgeRecord[];
}

export interface FlowSummary extends FlowRecord {
  nodeCount: number;
}

export interface FlowDraft {
  name: string;
  description: string | null;
  enabled: boolean;
  editorMode: FlowEditorMode;
}

export interface FlowWithCanvas {
  flow: FlowRecord;
  canvas: FlowCanvas;
}

/** Whose flows: those of one resource, or the global ones. */
export type FlowOwnerRef = { scope: 'resource'; resourceId: number } | { scope: 'global' };

/** A node somewhere, with the flow it is in: what link targets are checked and picked against. */
export interface FlowNodeLocation {
  nodeId: string;
  nodeType: string;
  /** The "Receive from flow" name; null for other nodes. */
  receiverName: string | null;
  flow: FlowRecord;
  /** The owning resource's name for a resource flow. */
  resourceName: string | null;
}

/** Node and edge ids are global; a saved canvas must not take ids that another flow owns. */
export class FlowCanvasIdConflictError extends Error {
  constructor(
    readonly nodeIds: string[],
    readonly edgeIds: string[],
  ) {
    super('Canvas ids are already used by another flow');
    this.name = 'FlowCanvasIdConflictError';
  }
}

export interface ReplaceCanvasOptions {
  /**
   * Whether a saved canvas still fits simple mode. A simple flow whose saved canvas does not is moved to the canvas
   * (editor mode advanced) in the same transaction.
   */
  fitsSimpleMode?: (saved: FlowCanvas) => boolean;
  /**
   * Looks once more, inside the transaction and before anything is written, at what may stand in the way of the save.
   * What it throws leaves the flow as it is.
   */
  assertMayWrite?: (scope: TransactionScope) => Promise<void>;
}

/**
 * Builds the audit event of a write from the canvas it replaced; undefined records nothing. `stopped` is what a stopped
 * flow held, whose canvas is empty.
 */
export type CanvasAuditFactory = (previous: FlowCanvas, stopped: StoppedFlowRecord | null) => AuditEvent | undefined;

/**
 * Flow definitions: the named flows of resources and the global flows. Replacing or deleting a canvas is atomic: the
 * previous canvas is read, the rows are replaced, and the audit row (when the factory returns one) commits or rolls
 * back with them. Nodes and edges are always written with the `resourceId` of their flow.
 */
export interface FlowGraphStore {
  loadCanvas(flowId: number): Promise<FlowCanvas>;

  /** The nodes of the given type in a resource's enabled flows; with `scope`, read inside that transaction. */
  findResourceNodes(
    resourceId: number,
    type: ResourceFlowNodeType,
    scope?: TransactionScope,
  ): Promise<FlowNodeRecord[]>;
  /** Like {@link findResourceNodes}, for several resources at once. */
  findNodesForResources(resourceIds: number[], type: ResourceFlowNodeType): Promise<FlowNodeRecord[]>;

  /** Where the given nodes are, the receive nodes of stopped flows included; nodes that do not exist are left out. */
  locateNodes(targets: Array<{ flowId: number; nodeId: string }>): Promise<FlowNodeLocation[]>;
  /**
   * Every "Receive from flow" node of the resource's flows (`resourceId`) and/or of the global flows, switched on or
   * off, oldest flow first, then those of stopped flows.
   */
  listLinkReceivers(filter: {
    resourceId?: number;
    global?: boolean;
    allResources?: boolean;
  }): Promise<FlowNodeLocation[]>;

  /**
   * Every enabled global flow with its canvas, lowest id first; with `scope`, read inside that transaction. With
   * `edges: false` the canvases come without their edges, for a caller that only looks at nodes.
   */
  loadEnabledGlobalCanvases(scope?: TransactionScope, options?: { edges?: boolean }): Promise<FlowWithCanvas[]>;
  /** Every enabled flow of a resource with its canvas, lowest id first. */
  loadEnabledResourceCanvases(resourceId: number): Promise<FlowWithCanvas[]>;

  /**
   * Those of the given node and edge ids that a flow other than `flowId` owns (the ids are global). For a canvas that
   * is not saved, such as a test's; `replaceCanvas` checks the same atomically.
   */
  findIdsOwnedElsewhere(
    flowId: number,
    ids: { nodeIds: string[]; edgeIds: string[] },
  ): Promise<{ nodeIds: string[]; edgeIds: string[] }>;

  /**
   * Replaces the canvas of a flow; a stopped flow can run again after it. Throws {@link FlowCanvasIdConflictError} (and changes nothing) when a node or edge
   * id belongs to another flow. Returns the canvas that was replaced and the one that was saved, or null when the
   * flow no longer exists.
   */
  replaceCanvas(
    flowId: number,
    canvas: FlowCanvasInput,
    audit: CanvasAuditFactory,
    options?: ReplaceCanvasOptions,
  ): Promise<{ previous: FlowCanvas; saved: FlowCanvas } | null>;

  /** Global flows are ordered by name, a resource's flows by id. */
  listFlows(owner: FlowOwnerRef): Promise<FlowSummary[]>;
  /** Only flows of that owner: a flow of another resource or scope is null. */
  findFlow(flowId: number, owner: FlowOwnerRef): Promise<FlowRecord | null>;
  /** Why a flow is stopped and its old canvas (encrypted); null for a flow that can run. */
  findStopped(flowId: number): Promise<StoppedFlowRecord | null>;
  createFlow(draft: FlowDraft, owner: FlowOwnerRef): Promise<FlowRecord>;
  /** Saves the metadata of a flow (name, description, enabled); the editor mode has writers of its own. */
  updateFlow(flow: Omit<FlowDraft, 'editorMode'> & { id: number }): Promise<FlowRecord>;
  /** Moves a flow to the canvas (editor mode advanced). */
  setAdvancedMode(flowId: number): Promise<void>;
  /**
   * Moves a flow to simple mode when its canvas, read under the canvas lock, `fits`; false (and nothing changed) when
   * it does not. A concurrent canvas save cannot slip in between the check and the change.
   */
  setSimpleModeIfFits(flowId: number, fits: (canvas: FlowCanvas) => boolean): Promise<boolean>;
  /**
   * Deletes a flow with its canvas. The canvas is read in the same transaction, so the audit row holds exactly what
   * was deleted. Returns false (recording nothing) when a concurrent delete got there first.
   */
  deleteFlow(
    flowId: number,
    audit: (canvas: FlowCanvas, stopped: StoppedFlowRecord | null) => AuditEvent,
  ): Promise<boolean>;
}
