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
