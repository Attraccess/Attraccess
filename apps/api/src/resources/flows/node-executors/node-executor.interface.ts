import type { TransactionContext } from '../../../database/transaction-context';
import { FlowNodeRecord, ResourceType } from '@attraccess/application-models';

export interface NodeProcessingResult {
  payload: object;
  /** The handle to continue on; without one the flow continues on the default output (`DEFAULT_OUTPUT_HANDLE`). */
  outputHandle?: string;
}

export type FlowFailureKind =
  'transport-dispatch' | 'acknowledgement-timeout' | 'controller-rejection' | 'node-failure';

export type MeteringReport =
  | { kind: 'ready'; baseline?: { value: string }; source?: string }
  | {
      kind: 'reading';
      value: string;
      mode?: 'total' | 'increment';
      observedAt?: string;
      source?: string;
    };

/** Identity of the metering operation a flow run belongs to; completion nodes reply through it. */
export interface MeteringRunContext {
  meterId: number;
  operationId: string;
  kind: 'start' | 'interim' | 'final' | 'boundary';
  complete(report: MeteringReport): Promise<void>;
}

export interface TemplateVariables {
  /** The variables of the flow the node belongs to. */
  flow: Record<string, unknown>;
  resource: Record<string, unknown>;
  global: Record<string, unknown>;
}

/**
 * Per-execution context handed to every node executor. Carries the active
 * transaction (if any) plus template helpers owned by the executor service so
 * executors stay free of the Handlebars/variable plumbing.
 */
export interface NodeExecutionContext {
  flowRunId?: string;
  /** The user whose action started this run; never taken from the payload, which nodes can replace. */
  actorUserId?: number;
  lifecycleAttemptId?: string;
  /** The session change the whole run started for, also where links took it to another resource. */
  originAttemptId?: string;
  /** Somebody tries the flow in the editor. */
  isTestRun?: boolean;
  /** Somebody unlocked or opened a door. */
  opensDoor?: boolean;
  lifecycleCandidateCancellation?: boolean;
  metering?: MeteringRunContext;
  /** The resource the run acts on: the node's own resource, or the triggering resource in a global flow. */
  resourceId?: number | null;
  /** The type of `resourceId`'s resource; undefined when there is none. */
  getResourceType?(): Promise<ResourceType | undefined>;
  transactionManager?: TransactionContext;
  /** Continues the run at the receivers a "Send to flow" node targets; only the engine provides it. */
  sendToLinks?(data: unknown): Promise<void>;
  compileTemplate(template: string, data: object): string;
  getTemplateVariables(data: object): TemplateVariables | undefined;
  setTemplateVariables(data: object, variables: TemplateVariables): void;
}

/**
 * Strategy interface implemented by one class per flow node type. The executor
 * service dispatches to these via a registry, keeping itself a thin orchestrator.
 */
export interface NodeExecutor {
  execute(node: FlowNodeRecord, input: object, ctx: NodeExecutionContext): Promise<NodeProcessingResult>;
  getFailureKind?(error: unknown): FlowFailureKind;
}
