import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  ResourceFlowVariableScope,
  VariableChangedNodeDataSchema,
  type FlowNodeRecord,
} from '@attraccess/application-models';
import { FLOW_TRIGGER_STORE, FlowTriggerStore } from '../flow-trigger-store.port';
import { ResourceFlowVariableChangedEvent } from '../events/flow-variable-changed.event';
import { ResourceFlowsExecutorService } from '../execution/resource-flows-executor.service';
import { isGlobalFlowNode } from '../execution/flow-node-queries';
import { ResourceFlowVariablesService } from './resource-flow-variables.service';

interface VariableTriggerStart {
  payload: object;
  triggeringResourceId: number | null;
}

@Injectable()
export class ResourceFlowVariableTriggerService {
  private readonly logger = new Logger(ResourceFlowVariableTriggerService.name);

  constructor(
    @Inject(FLOW_TRIGGER_STORE) private readonly triggers: FlowTriggerStore,
    private readonly executor: ResourceFlowsExecutorService,
    private readonly variables: ResourceFlowVariablesService,
  ) {}

  @OnEvent(ResourceFlowVariableChangedEvent.EVENT_NAME)
  async handle(event: ResourceFlowVariableChangedEvent): Promise<void> {
    // A resource variable only concerns that resource's own flows; global flows react to every resource. A flow
    // variable only concerns the nodes of its flow.
    const candidates = await this.triggers.findVariableTriggerNodes(
      event.scope === ResourceFlowVariableScope.RESOURCE ? event.resourceId : null,
      event.scope === ResourceFlowVariableScope.FLOW ? event.flowId : null,
    );

    // One after the other up to the start, so flows start in the order of the lookup; no flow waits for another's run.
    const runs: Promise<void>[] = [];
    for (const node of candidates) {
      try {
        const start = await this.startOf(node, event);
        if (start) runs.push(this.run(node, start));
      } catch (error) {
        this.logFailure(node, error);
      }
    }
    await Promise.all(runs);
  }

  /** Runs a flow to its end. Never rejects. */
  private async run(node: FlowNodeRecord, { payload, triggeringResourceId }: VariableTriggerStart): Promise<void> {
    try {
      await this.executor.startFlow(node, { payload }, undefined, new Map(), { triggeringResourceId });
    } catch (error) {
      this.logFailure(node, error);
    }
  }

  private logFailure(node: FlowNodeRecord, error: unknown): void {
    this.logger.error(
      `Variable trigger node ${node.id} of flow ${node.flowId} failed: ${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
  }

  /** What a run of this node starts with, or null when the change does not concern it. */
  private async startOf(
    node: FlowNodeRecord,
    event: ResourceFlowVariableChangedEvent,
  ): Promise<VariableTriggerStart | null> {
    const parsed = VariableChangedNodeDataSchema.safeParse(node.data);
    if (!parsed.success) {
      this.logger.warn(`Variable trigger node ${node.id} of flow ${node.flowId} has invalid data`);
      return null;
    }
    const { watches, source } = parsed.data;

    const matchesWatch = watches.some((w) => w.scope === event.scope && w.key === event.key);
    if (!matchesWatch) return null;

    const isGlobal = isGlobalFlowNode(node);
    // The resource a run acts on: the node's own, or in a global flow the resource whose variable changed, or the
    // one that made the change (a flow variable has no resource of its own).
    const triggeringResourceId = isGlobal
      ? event.scope === ResourceFlowVariableScope.RESOURCE
        ? event.resourceId
        : event.scope === ResourceFlowVariableScope.FLOW
          ? event.sourceResourceId
          : null
      : node.resourceId;

    if (!isGlobal && event.scope === ResourceFlowVariableScope.RESOURCE && event.resourceId !== node.resourceId) {
      return null;
    }
    // A flow variable wakes only the nodes of its own flow, whatever the store returned.
    if (event.scope === ResourceFlowVariableScope.FLOW && node.flowId !== event.flowId) {
      return null;
    }

    if (source === 'exclude-self') {
      const changedBySelf =
        event.scope === ResourceFlowVariableScope.FLOW
          ? // A flow variable's "self" is its flow.
            event.changedByFlowId === node.flowId
          : isGlobal
            ? event.sourceFlowId === node.flowId
            : event.sourceResourceId === node.resourceId && event.sourceFlowId == null;
      if (changedBySelf) return null;
    }

    const variableSnapshot: {
      flow: Record<string, unknown>;
      resource: Record<string, unknown>;
      global: Record<string, unknown>;
    } = { flow: {}, resource: {}, global: {} };
    const flowKeys = watches.filter((w) => w.scope === 'flow').map((w) => w.key);
    const resourceKeys = watches.filter((w) => w.scope === 'resource').map((w) => w.key);
    const globalKeys = watches.filter((w) => w.scope === 'global').map((w) => w.key);
    const noOwner = { resourceId: null, flowId: null };
    if (flowKeys.length > 0) {
      variableSnapshot.flow = await this.variables.getMany(
        ResourceFlowVariableScope.FLOW,
        { resourceId: null, flowId: node.flowId },
        flowKeys,
      );
    }
    if (resourceKeys.length > 0 && triggeringResourceId !== null) {
      variableSnapshot.resource = await this.variables.getMany(
        ResourceFlowVariableScope.RESOURCE,
        { resourceId: triggeringResourceId, flowId: null },
        resourceKeys,
      );
    }
    if (globalKeys.length > 0) {
      variableSnapshot.global = await this.variables.getMany(ResourceFlowVariableScope.GLOBAL, noOwner, globalKeys);
    }

    return {
      payload: {
        change: {
          scope: event.scope,
          key: event.key,
          previousValue: event.previousValue,
          newValue: event.newValue,
          changedAt: event.changedAt.toISOString(),
          sourceResourceId: event.sourceResourceId,
        },
        variables: variableSnapshot,
      },
      triggeringResourceId,
    };
  }
}
