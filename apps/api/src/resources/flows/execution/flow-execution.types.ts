import type { FlowNodeRecord, ResourceType } from '@attraccess/application-models';
import { MeteringRunContext } from '../node-executors';
import type { FlowTestRun } from '../edit-session/test-draft';

/** A step that ended its branch of a run; what comes behind it never ran. */
export interface FailedFlowStep {
  node: FlowNodeRecord;
  /** The resource the step acted on. */
  resourceId: number | null;
}

export interface FlowExecutionOptions {
  /** The user whose action started this run (start, stop, takeover, button press); none for a run a device or a timer started. */
  actorUserId?: number;
  lifecycleAttemptId?: string;
  lifecycleCandidateCancellation?: boolean;
  /** The run started because somebody unlocked or opened a door. */
  opensDoor?: boolean;
  metering?: MeteringRunContext;
  /**
   * The resource whose event started this run. Nodes of global flows have no resource of their own; they act on
   * this one. Resource-flow nodes always use their own resource. Unset for runs without a triggering resource.
   */
  triggeringResourceId?: number | null;
  /** How many links this run path has passed; the run fails after `MAX_LINK_HOPS`. */
  linkHops?: number;
  /** How many receivers this run has started in all; shared by all its branches, the run fails after `MAX_LINK_RECEIVER_RUNS`. */
  linkBudget?: { started: number };
  /**
   * Set at the first link hop: the resource the run started for and its session start/stop and meter context. Only
   * receivers acting on that resource get the context, also when the run comes back to it through other resources.
   */
  linkOrigin?: Pick<FlowExecutionOptions, 'lifecycleAttemptId' | 'lifecycleCandidateCancellation' | 'metering'> & {
    resourceId: number | null;
  };
  /** Filled while the run goes on, for a caller that has to know where it was cut off; shared by all its branches. */
  failedSteps?: FailedFlowStep[];
  /** A test of an unsaved canvas: the nodes of its flow follow that canvas instead of the saved one. */
  testRun?: FlowTestRun;
}

export interface UsageEventData {
  resource: {
    id: number;
    name: string;
    metadata?: Record<string, unknown> | null;
  };
  event: {
    timestamp: string;
  };
  usage: {
    start: string;
    end: string;
  };
  user: {
    id: number;
    username: string;
    firstName: string | null;
    lastName: string | null;
    displayName: string;
    externalIdentifier: string;
  };
  previousUser?: {
    id: number;
    username: string;
    firstName: string | null;
    lastName: string | null;
    displayName: string;
    externalIdentifier: string;
  };
}

export interface FlowResourceContext {
  id: number;
  name?: string;
  type?: ResourceType;
  metadata?: Record<string, unknown> | null;
}
