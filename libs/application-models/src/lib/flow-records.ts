import type { StoppedFlowSummary } from './stopped-flow';
import { ResourceFlowNodeType } from './node-type';
import { ResourceFlowVariableScope } from './resourceFlowVariable';
import { ResourceType } from './resource-type';

/** Which kind of flow an owner is: bound to one resource, or reacting to events of every resource. */
export type FlowScope = 'resource' | 'global';

export type ResourceFlowVariableValueType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null';

/** How a flow is edited: with the wizard of simple mode, or on the canvas. A simple flow's graph fits the wizard exactly. */
export type FlowEditorMode = 'simple' | 'advanced';

/** A named flow: one of a resource's flows, or a global flow. */
export interface FlowRecord {
  id: number;
  name: string;
  description: string | null;
  enabled: boolean;
  editorMode: FlowEditorMode;
  scope: FlowScope;
  /** The owning resource of a resource flow; null for a global flow. */
  resourceId: number | null;
  /** Set while the flow waits for its repair; it has no nodes then and never runs. */
  stopped: StoppedFlowSummary | null;
  createdAt: Date;
  updatedAt: Date;
}

interface FlowNodePosition {
  x: number;
  y: number;
}

/**
 * A node of a flow. `resourceId` is a copy of the flow's owner: set for a resource flow, null for a global flow, so it
 * (not `flowId`, which every node has) tells the two apart.
 */
export interface FlowNodeRecord {
  id: string;
  type: ResourceFlowNodeType;
  position: FlowNodePosition;
  data: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  resourceId: number | null;
  flowId: number;
  /**
   * Set on a node of an unsaved canvas that a test in the flow editor runs: the id of that test. Such a node is not
   * saved; its run follows the edges of the tested canvas and starts at most once.
   */
  testRunId?: string;
}

export interface FlowEdgeRecord {
  id: string;
  source: string;
  sourceHandle: string | null;
  target: string;
  targetHandle: string | null;
  createdAt: Date;
  updatedAt: Date;
  resourceId: number | null;
  flowId: number;
}

/** The canvas an owner saves: what the editor sends, without timestamps. */
export interface FlowCanvasInput {
  nodes: Array<{ id: string; type: string; position: FlowNodePosition; data?: Record<string, unknown> | null }>;
  edges: Array<{
    id: string;
    source: string;
    sourceHandle: string | null;
    target: string;
    targetHandle: string | null;
  }>;
}

export interface FlowVariableRecord {
  id: number;
  scope: ResourceFlowVariableScope;
  /** The owning resource of a resource-scoped variable; null otherwise. */
  resourceId: number | null;
  /** The owning flow of a flow-scoped variable; null otherwise. */
  flowId: number | null;
  key: string;
  /** JSON-stringified value. */
  value: string;
  valueType: ResourceFlowVariableValueType;
  createdAt: Date;
  updatedAt: Date;
}

/** What a flow run knows about the resource it acts on. */
export interface FlowResourceRecord {
  id: number;
  name: string;
  type: ResourceType;
  /** A door that only opens: it fires door unlocked, never locked or unlatched. */
  accessOnly: boolean;
  metadata: Record<string, unknown> | null;
}

/** Who edits a flow: while the lease lasts, the flow is paused and only this user may save or test it. */
export interface FlowEditLeaseHolder {
  userId: number;
  displayName: string;
}

/** A test of the unsaved canvas, armed in the flow editor. Times are ISO strings. */
export interface FlowTestState {
  id: string;
  startedAt: string;
  /** The test listens for a trigger until then. */
  expiresAt: string;
  /** "Load input data": run only the nodes on the way to this node, and stop before it. Null for a whole test. */
  targetNodeId: string | null;
  /** When a trigger started the test's one run. */
  claimedAt: string | null;
  finishedAt: string | null;
  /** Whether that run failed; null until it finished. */
  failed: boolean | null;
}

/** The edit lease of a flow. Times are ISO strings. */
export interface FlowEditLease {
  holder: FlowEditLeaseHolder;
  startedAt: string;
  /** The flow runs again after this unless the editor renews the lease. */
  expiresAt: string;
  test: FlowTestState | null;
}
