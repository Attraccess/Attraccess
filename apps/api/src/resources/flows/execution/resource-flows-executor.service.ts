import { optionalUserDisplayName } from '@attraccess/shared';
import { Inject, Injectable, ForbiddenException, NotFoundException, Logger, Optional } from '@nestjs/common';

import {
  FlowNodeRecord,
  UsageSession,
  ResourceFlowNodeType,
  ResourceUsageAction,
} from '@attraccess/application-models';

import type { TransactionContext } from '../../../database/transaction-context';
import { UNIT_OF_WORK, UnitOfWork } from '../../../database/unit-of-work';
import { FLOW_BILLING_ITEM_STORE, FlowBillingItemStore } from '../flow-billing-item-store.port';
import { FLOW_TRIGGER_STORE, type FlowButton, FlowTriggerStore } from '../flow-trigger-store.port';

import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';

import { FlowDefinitionsChangedEvent } from '../events/flow-definitions-changed.event';

import { ResourceFlowChangedEvent } from '../events/resource-flow-changed.event';

import { ResourceFlowVariablesService } from '../variables/resource-flow-variables.service';

import { FlowLogRecorderService } from '../logs/flow-log-recorder.service';

import type { ResourceUsageService } from '../../usage/sessions/resource-usage.service';

import { ResourceHealthService } from '../../health/resource-health.service';

import { CronTimer } from '../../../metrics/instrumentation/cron/cron.helper';

import { FlowTimer } from '../../../metrics/instrumentation/flow/flow.helper';

import { ResourceOperatingIntervalService } from '../../operating-intervals/resource-operating-interval.service';

import type { ResourceMeteringService } from '../../metering/resource-metering.service';

import { heartbeatKey, NodeExecutor, NodeProcessingResult } from '../node-executors';

import type { FlowExecutionOptions, UsageEventData, FlowResourceContext } from './flow-execution.types';

import { FlowExecutionContext } from './flow-execution-context';

import { ResourceSessionStartedEvent } from '../../usage/events/resource-usage.events';

import { ExternalEffectFailureError } from '../errors/external-effect-failure.error';

import { FlowExecutionError } from '../errors/flow-execution.error';

import { Cron, CronExpression } from '@nestjs/schedule';

import { FlowExecutionEngine, settleFlowBranches } from './flow-execution-engine';

import { FlowTriggerDispatcher } from './trigger-dispatcher';

import { FlowResourceMonitor } from './resource-monitor';

import { DeviceNodesService } from '../../../devices/flow/device-nodes.service';

import { buildNodeExecutorRegistry, meteringNodeExecutors, usageNodeExecutors } from './node-executor-registry';

import { isGlobalFlowNode, triggerAppliesToResourceType } from './flow-node-queries';

import { FLOW_EDIT_LEASE_STORE, type FlowEditLeaseStore } from '../edit-session/flow-edit-lease.port';

import { FlowTestRuns } from '../edit-session/flow-test-runs';

const OPENS_DOOR: ReadonlySet<ResourceFlowNodeType> = new Set([
  ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLOCKED,
  ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLATCHED,
]);

@Injectable()
export class ResourceFlowsExecutorService {
  public constructor(
    @Inject(FLOW_TRIGGER_STORE)
    protected readonly flowStore: FlowTriggerStore,
    flowLogs: FlowLogRecorderService,
    @Inject(FLOW_BILLING_ITEM_STORE)
    protected readonly billingItems: FlowBillingItemStore,
    @Inject(UNIT_OF_WORK)
    protected readonly unitOfWork: UnitOfWork,
    resourceHealthService: ResourceHealthService,
    variablesService: ResourceFlowVariablesService,
    cronTimer: CronTimer,
    flowTimer: FlowTimer,
    operatingIntervals: ResourceOperatingIntervalService,
    devices: DeviceNodesService,
    @Inject(FLOW_EDIT_LEASE_STORE) leases: FlowEditLeaseStore,
    @Optional() events?: EventEmitter2,
  ) {
    // A claimed or finished test no longer offers its buttons: the resource page and readers fetch them again.
    this.testRuns = new FlowTestRuns(leases, this.logger, ({ resourceId }) => {
      if (resourceId !== null) {
        events?.emit(ResourceFlowChangedEvent.EVENT_NAME, new ResourceFlowChangedEvent(resourceId));
      }
    });
    this.nodeExecutors = buildNodeExecutorRegistry({
      resourceActivity: this.resourceActivity,
      heartbeatLastSeen: this.heartbeatLastSeen,
      resourceHealthService,
      operatingIntervals,
      variablesService,
      devices,
    });
    this.engine = new FlowExecutionEngine(
      flowStore,
      flowLogs,
      flowTimer,
      this.nodeExecutors,
      new FlowExecutionContext(flowStore, variablesService),
      this.logger,
    );
    this.triggers = new FlowTriggerDispatcher(flowStore, (nodes, data) => this.startFlow(nodes, data), this.logger);
    this.monitor = new FlowResourceMonitor(
      flowStore,
      this.resourceActivity,
      this.heartbeatLastSeen,
      resourceHealthService,
      cronTimer,
      (node, data, options) => this.startFlow(node, data, undefined, new Map(), options),
      this.logger,
    );
  }

  protected readonly logger = new Logger('ResourceFlowsExecutorService');

  protected readonly resourceActivity = new Map<number, Date>();

  protected readonly heartbeatLastSeen = new Map<string, Date>();

  protected readonly engine: FlowExecutionEngine;

  /** Shared with the engine by reference, so executors attached later reach it. Never copy it. */
  protected readonly nodeExecutors: Partial<Record<ResourceFlowNodeType, NodeExecutor>>;

  protected resourceUsageService?: ResourceUsageService;

  /**
   * Usage and metering depend on flows (they start flow runs) while some flow nodes call back into them, so
   * `ResourceUsageFlowsBridge` and `ResourceMeteringFlowsBridge` attach them here at startup instead of flows
   * injecting them, which would make the modules import each other.
   */
  public attachUsage(resourceUsageService: ResourceUsageService): void {
    this.resourceUsageService = resourceUsageService;
    Object.assign(this.nodeExecutors, usageNodeExecutors(resourceUsageService, this.billingItems, this.unitOfWork));
  }

  public attachMetering(metering: ResourceMeteringService): void {
    Object.assign(this.nodeExecutors, meteringNodeExecutors(metering));
  }

  protected get usage(): ResourceUsageService {
    if (!this.resourceUsageService) throw new Error('Resource usage is not attached to flows');
    return this.resourceUsageService;
  }

  protected readonly triggers: FlowTriggerDispatcher;

  /** Tests in the flow editor; their trigger nodes (marked with `testRunId`) start a run of the tested canvas, once. */
  protected readonly testRuns: FlowTestRuns;

  protected readonly monitor: FlowResourceMonitor;

  public async pressButton(resourceId: number, buttonId: string, executingUserId: number) {
    // With parallel sessions any active session owner may press the machine's buttons.
    const activeSessions = await this.usage.getActiveSessionsForResource(resourceId);
    const pressingSession = activeSessions.find((session) => session.userId === executingUserId);

    if (!executingUserId || !pressingSession) {
      throw new ForbiddenException('You are not allowed to press this button');
    }

    const button = await this.flowStore.findButton(resourceId, buttonId.toString());

    if (!button) {
      throw new NotFoundException('UNKNOWN_BUTTON_ID', { cause: { buttonId } });
    }

    // The pressing owner's session is the triggering session for end-session and billing nodes.
    await this.startFlow(button, { payload: { usageId: pressingSession.id } }, undefined, new Map(), {
      actorUserId: executingUserId,
    });
  }

  /**
   * The buttons {@link pressButton} presses, for the resource page and readers: those of the enabled flows nobody edits
   * and, in place of a paused flow's, those of a test that waits (see `FlowTriggerStore.findButtons`).
   */
  public findButtons(resourceIds: readonly number[]): Promise<FlowButton[]> {
    return this.flowStore.findButtons(resourceIds);
  }

  public getHeartbeatLastSeen(resourceId: number, identifier: string): Date | undefined {
    return this.heartbeatLastSeen.get(heartbeatKey(resourceId, identifier));
  }

  public trackResourceActivity(resourceId: number) {
    this.resourceActivity.set(resourceId, new Date());
  }

  /**
   * Runs the trigger nodes of the resource's own flow together with the matching nodes of enabled global flows,
   * with the same transaction and options. A failing global flow therefore fails the run like the resource's own.
   */
  public async runFlow(
    resourceId: number,
    triggerNodeType: ResourceFlowNodeType,
    initialData: object = {},
    transactionManager?: TransactionContext,
    options: FlowExecutionOptions = {},
  ): Promise<object[]> {
    const allNodes = await this.flowStore.findTriggerNodesForResource(resourceId, triggerNodeType, transactionManager);

    // Metering runs belong to one meter of one resource; global flows never take part.
    let nodes = options.metering
      ? allNodes.filter((node) => !isGlobalFlowNode(node) && node.data?.meterId === options.metering?.meterId)
      : allNodes;

    if (nodes.some(isGlobalFlowNode)) {
      const resource = await this.flowStore.findResource(resourceId, transactionManager);
      nodes = nodes.filter(
        (node) => !isGlobalFlowNode(node) || triggerAppliesToResourceType(node.type, resource?.type),
      );
    }

    if (nodes.length === 0) {
      this.logger.debug(
        `No flow nodes found for trigger node type '${triggerNodeType}' and resource ID: ${resourceId}`,
      );
      return [];
    }

    // TODO: propagate errors so when calling runFlow you can react to them and they dont get ignored
    const results = await this.startFlow(nodes, { payload: initialData }, transactionManager, new Map(), {
      ...options,
      triggeringResourceId: resourceId,
    });
    return results.map((r) => r.payload);
  }

  protected async triggerResourceUsageNode(
    resourceId: number,
    eventType: ResourceFlowNodeType,
    eventData: UsageEventData,
  ) {
    this.logger.debug(`Looking for flow nodes of type '${eventType}' for resource ID: ${resourceId}`);
    await this.runFlow(resourceId, eventType, eventData, undefined, { opensDoor: OPENS_DOOR.has(eventType) });
  }

  protected async handleResourceUsage(usage: UsageSession, inputType: ResourceFlowNodeType) {
    const { resource } = usage;

    this.logger.log(`Handling resource usage event for resource ID: ${resource.id}`);

    try {
      await this.triggerResourceUsageNode(resource.id, inputType, {
        event: {
          timestamp: (usage.endTime ?? usage.startTime)?.toISOString(),
        },
        usage: {
          start: usage.startTime.toISOString(),
          end: usage.endTime ? usage.endTime.toISOString() : null,
        },
        user: {
          id: usage.user.id,
          username: usage.user.username,
          firstName: usage.user.firstName ?? null,
          lastName: usage.user.lastName ?? null,
          displayName: optionalUserDisplayName(usage.user) ?? '',
          externalIdentifier: usage.user.externalIdentifier,
        },
        resource: {
          id: usage.resource.id,
          name: usage.resource.name,
          metadata: usage.resource.metadata ?? null,
        },
      });
      this.logger.log(`Successfully processed resource usage event for resource ID: ${resource.id}`);
    } catch (error) {
      this.logger.error(`Failed to handle resource usage event for resource ID: ${resource.id}`, error.stack);
      throw error;
    }
  }

  /**
   * Door actions wait for their flows (`emitAsync`). As with a usage start, a failed external effect set to fail
   * the flow, or a flow error, fails the action, so the person who opened the door sees it; the stored action stays.
   */
  @OnEvent(ResourceSessionStartedEvent.EVENT_NAME, { suppressErrors: false })
  async handleResourceSessionStartedEvent(event: ResourceSessionStartedEvent) {
    try {
      const { usage } = event;

      switch (usage.usageAction) {
        case ResourceUsageAction.Usage:
          // handled by the resource usage service
          break;
        case ResourceUsageAction.DoorLock:
          // TODO: directly trigger the flow instead of relying on the event emitter
          await this.handleResourceUsage(usage, ResourceFlowNodeType.INPUT_RESOURCE_DOOR_LOCKED);
          break;
        case ResourceUsageAction.DoorUnlock:
          // TODO: directly trigger the flow instead of relying on the event emitter
          await this.handleResourceUsage(usage, ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLOCKED);
          break;
        case ResourceUsageAction.DoorUnlatch:
          // TODO: directly trigger the flow instead of relying on the event emitter
          await this.handleResourceUsage(usage, ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLATCHED);
          break;

        default: {
          const exhaustiveCheck: never = usage.usageAction;
          throw new Error(`Unknown resource usage action: ${exhaustiveCheck}`);
        }
      }
    } catch (error) {
      this.logger.error(`Failed to handle resource usage event`, error.stack);
      if (error instanceof ExternalEffectFailureError || error instanceof FlowExecutionError) {
        throw error;
      }
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  public async checkResourceActivity() {
    return this.monitor.checkResourceActivity();
  }

  @Cron(CronExpression.EVERY_MINUTE)
  public async checkHealthHeartbeats() {
    return this.monitor.checkHealthHeartbeats();
  }

  /** Someone began or ended editing a flow, among others. */
  @OnEvent(FlowDefinitionsChangedEvent.EVENT_NAME)
  public async flowsChanged() {
    await this.monitor.trackHeartbeatPauses();
  }

  public async startFlow(
    node: FlowNodeRecord | FlowNodeRecord[],
    data: NodeProcessingResult,
    transactionManager?: TransactionContext,
    resourceContextCache: Map<number, FlowResourceContext> = new Map(),
    options: FlowExecutionOptions = {},
  ): Promise<NodeProcessingResult[]> {
    const nodes = Array.isArray(node) ? node : [node];
    const saved = nodes.filter((candidate) => !candidate.testRunId);
    if (saved.length === nodes.length) {
      return this.engine.startFlow(node, data, transactionManager, resourceContextCache, options);
    }
    // A test runs like a saved flow: same event, transaction and options, only its graph is the tested canvas.
    const tests = await this.testRuns.claim(nodes);
    const runs: Promise<NodeProcessingResult[]>[] = [];
    if (saved.length > 0) {
      runs.push(this.engine.startFlow(saved, data, transactionManager, resourceContextCache, options));
    }
    for (const { nodes: testNodes, testRun } of tests) {
      runs.push(
        this.engine
          .startFlow(testNodes, structuredClone(data), transactionManager, resourceContextCache, {
            ...options,
            testRun,
          })
          .then(
            async (results) => {
              await this.testRuns.finish(testRun, false);
              return results;
            },
            async (error) => {
              await this.testRuns.finish(testRun, true);
              throw error;
            },
          ),
      );
    }
    return settleFlowBranches(runs);
  }

  public async triggerPluginFlows(
    pluginName: string,
    nodeType: string,
    matches: (config: Record<string, unknown>, nodeId: string) => boolean,
    payload: object,
  ): Promise<void> {
    return this.triggers.triggerPluginFlows(pluginName, nodeType, matches, payload);
  }
}
