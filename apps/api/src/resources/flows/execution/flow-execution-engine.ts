import { Logger } from '@nestjs/common';

import {
  canLinkTo,
  FlowNodeRecord,
  LinkOutNodeDataSchema,
  MAX_LINK_HOPS,
  MAX_LINK_RECEIVER_RUNS,
  ResourceFlowNodeType,
} from '@attraccess/application-models';

import type { TransactionContext } from '../../../database/transaction-context';

import { DEFAULT_OUTPUT_HANDLE, type FlowTriggerStore } from '../flow-trigger-store.port';

import { FlowLogRecorderService } from '../logs/flow-log-recorder.service';

import { FlowTimer } from '../../../metrics/instrumentation/flow/flow.helper';

import { NodeExecutor, NodeProcessingResult } from '../node-executors/index';

import { FlowExecutionContext } from './flow-execution-context';

import type { FlowExecutionOptions, FlowResourceContext } from './flow-execution.types';
import { ResourceFlowLogType } from '../dto/flow-log.dto';

import { ExternalEffectFailureError } from '../errors/external-effect-failure.error';
import { FlowExecutionError, flowRefusalBehind } from '../errors/flow-execution.error';
import type { LinkReceiver, LinkReceiverSearch } from '../flow-trigger-store.port';

import { getPluginFlowNode } from '../../../plugin-system/flows/node-registry';

import { DeviceNodeFailure } from '../../../devices/errors';

import { resolveNodeFailurePolicy } from './node-failure-policy';

import { randomBytes } from 'crypto';
import { testRunIdOf, testRunOf } from '../edit-session/test-draft';
import { receiversToRun } from './link-receivers';

/**
 * Lifecycle-fatal errors outrank ordinary ones, so a branch failing first cannot mask them. A refusal somebody built
 * into the flow comes first: a failed device may be overridden (a session ends anyway), the refusal never.
 */
function flowErrorRank(error: unknown): number {
  if (flowRefusalBehind(error)) return 2;
  if (error instanceof ExternalEffectFailureError) return 1;
  return 0;
}

export async function settleFlowBranches(branches: Promise<NodeProcessingResult[]>[]): Promise<NodeProcessingResult[]> {
  // A failed branch cannot release a lifecycle reservation while sibling effects are still running.
  // Wait for work already started, then keep the highest-ranked failure (first seen within a rank).
  let failure: { error: unknown } | undefined;
  const results = await Promise.allSettled(
    branches.map((branch) =>
      branch.catch((error) => {
        if (!failure || flowErrorRank(error) > flowErrorRank(failure.error)) {
          failure = { error };
        }
        throw error;
      }),
    ),
  );
  if (failure) throw failure.error;
  return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
}

const CORE_NODE_TYPES: ReadonlySet<string> = new Set(Object.values(ResourceFlowNodeType));

export class FlowExecutionEngine {
  public constructor(
    protected readonly flowStore: Pick<
      FlowTriggerStore,
      | 'findOutgoingEdges'
      | 'findNodeOnCanvasOf'
      | 'findLinkReceiver'
      | 'findLinkReceiversByName'
      | 'findStoppedReceivers'
    >,
    protected readonly flowLogs: FlowLogRecorderService,
    protected readonly flowTimer: FlowTimer,
    protected readonly nodeExecutors: Partial<Record<ResourceFlowNodeType, NodeExecutor>>,
    protected readonly context: FlowExecutionContext,
    protected readonly logger: Logger,
  ) {}

  protected async executeNextNodes(
    flowRunId: string,
    node: FlowNodeRecord,
    resultOfPreviousNode: NodeProcessingResult,
    transactionManager?: TransactionContext,
    resourceContextCache?: Map<number, FlowResourceContext>,
    options: FlowExecutionOptions = {},
  ): Promise<NodeProcessingResult[]> {
    this.logger.debug(`Looking for outgoing edges from node ID: ${node.id} (Type: ${node.type})`);

    // Edges and targets must belong to the same flow; another flow's nodes (e.g. a disabled one) never run.
    // A result without a handle continues on the default output only, never on `failure` or another branch.
    const handle = resultOfPreviousNode.outputHandle ?? DEFAULT_OUTPUT_HANDLE;
    const testRun = testRunOf(node, options);
    const edgesFromThisNode = testRun
      ? testRun.edges.filter(
          (edge) =>
            edge.source === node.id &&
            (edge.sourceHandle ?? DEFAULT_OUTPUT_HANDLE) === handle &&
            // "Load input data" runs only what leads to its node.
            (!testRun.onTheWay || testRun.onTheWay.has(edge.target) || edge.target === testRun.targetNodeId),
        )
      : await this.flowStore.findOutgoingEdges(node, handle, transactionManager);

    if (edgesFromThisNode.length === 0) {
      this.logger.debug(
        `No outgoing edges found from node ID: ${node.id} (Type: ${node.type}) - flow execution stops here`,
      );
      return [resultOfPreviousNode];
    }

    this.logger.debug(
      `Found ${edgesFromThisNode.length} outgoing edge(s) from node ID: ${node.id} (Type: ${node.type})`,
    );

    // Execute each edge individually instead of deduplicating target nodes
    const edgePromises = edgesFromThisNode.map(async (edge) => {
      const targetNode = testRun
        ? (testRun.nodes.get(edge.target) ?? null)
        : await this.flowStore.findNodeOnCanvasOf(node, edge.target, transactionManager);

      if (!targetNode) {
        this.logger.warn(`Target node ${edge.target} not found for edge from node ${node.id}`);
        return [] as NodeProcessingResult[];
      }

      return this.processNode(
        flowRunId,
        targetNode,
        resultOfPreviousNode,
        transactionManager,
        resourceContextCache,
        options,
      );
    });

    return settleFlowBranches(edgePromises);
  }

  protected errorReason(error: unknown): string {
    if (error instanceof Error) {
      return error.message || error.name;
    }

    if (typeof error === 'string') {
      return error || 'Unknown error';
    }

    if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
      return error.message || 'Unknown error';
    }

    try {
      const serialized = JSON.stringify(error);
      return serialized && serialized !== '{}' ? serialized : 'Unknown error';
    } catch {
      return String(error);
    }
  }

  protected async processNode(
    flowRunId: string,
    node: FlowNodeRecord,
    resultOfPreviousNode: NodeProcessingResult,
    transactionManager?: TransactionContext,
    resourceContextCache?: Map<number, FlowResourceContext>,
    options: FlowExecutionOptions = {},
  ): Promise<NodeProcessingResult[]> {
    this.logger.debug(
      `Processing flow node - ID: ${node.id}, Type: ${node.type}, Resource ID: ${node.resourceId}, Flow ID: ${node.flowId}`,
    );

    const startTime = Date.now();
    const runResourceId = this.context.resolveRunResourceId(node, options);
    const testRun = testRunOf(node, options);
    if (testRun?.targetNodeId === node.id) {
      return this.stopBeforeTarget(flowRunId, node, resultOfPreviousNode, runResourceId, options, transactionManager);
    }

    let responseOfNode: NodeProcessingResult = { payload: {} };
    let dispatchStarted = false;

    try {
      // Log the start of node processing
      const input = (await this.context.withResourceContext(
        runResourceId,
        node.flowId,
        resultOfPreviousNode.payload,
        transactionManager,
        resourceContextCache,
      )) as object;

      this.flowLogs.record({
        flowRunId,
        nodeId: node.id,
        resourceId: node.resourceId,
        flowId: node.flowId,
        type: ResourceFlowLogType.NODE_PROCESSING_STARTED,
        payload: () => ({ input }),
        testRunId: testRunIdOf(options),
      });

      dispatchStarted = true;
      responseOfNode = await this.flowTimer.timeNode(node.type, () =>
        this.dispatchNode(flowRunId, node, input, transactionManager, options, runResourceId, resourceContextCache),
      );

      const processingTime = Date.now() - startTime;
      this.logger.debug(`Successfully processed flow node ID: ${node.id} (Type: ${node.type}) in ${processingTime}ms`);

      responseOfNode.payload = (await this.context.withResourceContext(
        runResourceId,
        node.flowId,
        responseOfNode.payload,
        transactionManager,
        resourceContextCache,
      )) as object;

      this.flowLogs.record({
        flowRunId,
        nodeId: node.id,
        resourceId: node.resourceId,
        flowId: node.flowId,
        type: ResourceFlowLogType.NODE_PROCESSING_COMPLETED,
        payload: () => ({ output: responseOfNode.payload }),
        testRunId: testRunIdOf(options),
      });
    } catch (error) {
      const processingTime = Date.now() - startTime;
      const { behavior: failureBehavior, kind: failureKind } = dispatchStarted
        ? resolveNodeFailurePolicy(node, error, this.nodeExecutors[node.type as ResourceFlowNodeType])
        : { behavior: undefined, kind: 'node-failure' as const };
      const errorMessage = this.errorReason(error);
      this.logger.error(
        `Failed to process flow node ID: ${node.id} (Type: ${node.type}) after ${processingTime}ms`,
        error instanceof Error ? error.stack : undefined,
      );

      this.flowLogs.record({
        flowRunId,
        nodeId: node.id,
        resourceId: node.resourceId,
        flowId: node.flowId,
        type: ResourceFlowLogType.NODE_PROCESSING_FAILED,
        payload: () => ({ error: errorMessage, failureKind, failureBehavior: failureBehavior ?? 'fail-flow' }),
        testRunId: testRunIdOf(options),
      });

      if (!failureBehavior || failureBehavior === 'fail-flow') {
        options.failedSteps?.push({ node, resourceId: runResourceId });
        throw failureBehavior === 'fail-flow'
          ? new ExternalEffectFailureError(errorMessage, error, failureKind)
          : error;
      }

      const flowError = { kind: failureKind, message: errorMessage };
      let payload = resultOfPreviousNode.payload;
      if (error instanceof DeviceNodeFailure) payload = { ...payload, ...error.payload, flowError };
      else if (failureBehavior === 'failure-output') payload = { ...payload, flowError };
      responseOfNode = {
        payload,
        outputHandle: failureBehavior === 'failure-output' ? 'failure' : DEFAULT_OUTPUT_HANDLE,
      };
    }

    return await this.executeNextNodes(
      flowRunId,
      node,
      responseOfNode,
      transactionManager,
      resourceContextCache,
      options,
    );
  }

  /**
   * "Load input data" reached its node: the node does not run. Its input is recorded, as when it would start, and the
   * run ends on this way.
   */
  private async stopBeforeTarget(
    flowRunId: string,
    node: FlowNodeRecord,
    resultOfPreviousNode: NodeProcessingResult,
    runResourceId: number | null,
    options: FlowExecutionOptions,
    transactionManager?: TransactionContext,
  ): Promise<NodeProcessingResult[]> {
    const input = await this.context.withResourceContext(
      runResourceId,
      node.flowId,
      resultOfPreviousNode.payload,
      transactionManager,
    );
    this.flowLogs.record({
      flowRunId,
      nodeId: node.id,
      resourceId: node.resourceId,
      flowId: node.flowId,
      type: ResourceFlowLogType.NODE_PROCESSING_STARTED,
      // The flag first: a long input is cut off at the end of the log entry, and the flag must survive the cut.
      payload: () => ({ stoppedBeforeNode: true, input }),
      testRunId: testRunIdOf(options),
    });
    return [resultOfPreviousNode];
  }

  protected async dispatchNode(
    flowRunId: string,
    node: FlowNodeRecord,
    input: object,
    transactionManager?: TransactionContext,
    options: FlowExecutionOptions = {},
    runResourceId: number | null = this.context.resolveRunResourceId(node, options),
    resourceContextCache?: Map<number, FlowResourceContext>,
  ): Promise<NodeProcessingResult> {
    // Core node types are looked up in the executor record.
    const executor = this.nodeExecutors[node.type as ResourceFlowNodeType];
    if (executor) {
      const context = this.context.buildExecutionContext(flowRunId, transactionManager, options, runResourceId);
      return executor.execute(node, input, {
        ...context,
        sendToLinks: (data) =>
          this.sendToLinks(
            flowRunId,
            node,
            data,
            input,
            runResourceId,
            transactionManager,
            resourceContextCache,
            options,
          ),
      });
    }

    // A core node without an executor means usage or metering was never attached; never hand it to a plugin.
    if (CORE_NODE_TYPES.has(node.type)) {
      throw new Error(`No executor attached for core flow node type: ${node.type}`);
    }

    // Plugin-contributed node types fall through to the plugin registry.
    const pluginNode = getPluginFlowNode(node.type);
    if (pluginNode) {
      if (pluginNode.isInput) {
        return { payload: input, outputHandle: DEFAULT_OUTPUT_HANDLE };
      }
      const result = await pluginNode.execute(
        { id: node.id, type: node.type, data: node.data as Record<string, unknown> },
        input,
        this.context.buildExecutionContext(flowRunId, transactionManager, options, runResourceId),
      );
      // A plugin node with one declared output (e.g. ['done']) continues on it when it names no handle.
      if (result.outputHandle === undefined && pluginNode.outputs.length === 1) {
        return { ...result, outputHandle: pluginNode.outputs[0] };
      }
      return result;
    }

    throw new Error(`No executor found for flow node type: ${node.type}`);
  }

  /** A warning on the send node of a "Send to flow" step. */
  private warnSender(flowRunId: string, sender: FlowNodeRecord, options: FlowExecutionOptions, warning: string): void {
    this.flowLogs.record({
      flowRunId,
      nodeId: sender.id,
      resourceId: sender.resourceId,
      flowId: sender.flowId,
      type: ResourceFlowLogType.NODE_WARNING,
      payload: () => ({ warning }),
      testRunId: testRunIdOf(options),
    });
  }

  /**
   * "Send to flow": continues this run at the receive nodes the send node targets, each with its own copy of the
   * payload, in the same run and transaction. Every target is checked before any starts, so a switched-off flow fails
   * the run without a part of it having run; a paused flow (being edited) is left out with a warning. Receivers run
   * side by side like the branches of one node. `IpadStopLocks` follows the same links without running them.
   */
  protected async sendToLinks(
    flowRunId: string,
    sender: FlowNodeRecord,
    rawData: unknown,
    input: object,
    runResourceId: number | null,
    transactionManager: TransactionContext | undefined,
    resourceContextCache: Map<number, FlowResourceContext> | undefined,
    options: FlowExecutionOptions,
  ): Promise<void> {
    const warn = (warning: string) => this.warnSender(flowRunId, sender, options, warning);
    if (options.testRun?.targetNodeId) {
      // "Load input data" stays in the tested flow: what other flows would do is no step on the way to its node.
      warn('Loading input data does not continue into other flows');
      return;
    }
    const hops = options.linkHops ?? 0;
    if (hops >= MAX_LINK_HOPS) {
      throw new FlowExecutionError(
        `A run may pass at most ${MAX_LINK_HOPS} links in a row. Flows that send to each other in a loop are not allowed`,
      );
    }
    const data = LinkOutNodeDataSchema.parse(rawData);
    const senderIsGlobal = sender.resourceId === null;

    let receivers: LinkReceiver[];
    if (data.mode === 'byName') {
      if (!senderIsGlobal) {
        throw new FlowExecutionError('Sending to receivers by name only works in global flows');
      }
      if (runResourceId === null) {
        throw new FlowExecutionError(
          "This node sends to the receivers of the run's resource, but the run has no triggering resource",
        );
      }
      const name = (data.name ?? '').trim();
      receivers = await this.flowStore.findLinkReceiversByName(runResourceId, name, transactionManager);
      await this.assertNoneStopped({ resourceId: runResourceId, name }, transactionManager);
      if (receivers.length === 0) {
        warn(`No receiver named "${name}" in the flows of resource ${runResourceId}`);
        return;
      }
    } else {
      // A receiver listed twice still starts once.
      const targets = [
        ...new Map(data.targets.map((target) => [`${target.flowId}:${target.nodeId}`, target])).values(),
      ];
      this.assertLinkBudget(options, targets.length);
      receivers = await Promise.all(
        targets.map(async (target) => {
          const receiver = await this.flowStore.findLinkReceiver(target.flowId, target.nodeId, transactionManager);
          if (!receiver) {
            await this.assertNoneStopped(target, transactionManager);
            throw new FlowExecutionError(
              `The receiver ${target.nodeId} of flow ${target.flowId} does not exist any more`,
            );
          }
          // A resource flow reaches its own resource's flows and global flows, never another resource's.
          if (!canLinkTo(sender.resourceId, receiver.node.resourceId)) {
            throw new FlowExecutionError(`The flow "${receiver.flow.name}" belongs to another resource`);
          }
          return receiver;
        }),
      );
    }

    receivers = receiversToRun(receivers, options, warn);
    if (receivers.length === 0) return;

    const budget = this.assertLinkBudget(options, receivers.length);
    budget.started += receivers.length;

    // The receiver acts on the resource of its flow, or on the one this run acts on in a global flow.
    const origin = options.linkOrigin ?? {
      resourceId: runResourceId,
      lifecycleAttemptId: options.lifecycleAttemptId,
      lifecycleCandidateCancellation: options.lifecycleCandidateCancellation,
      metering: options.metering,
    };
    const hopOptions: FlowExecutionOptions = {
      ...options,
      triggeringResourceId: runResourceId,
      linkHops: hops + 1,
      linkBudget: budget,
      linkOrigin: origin,
    };
    await settleFlowBranches(
      receivers.map(({ node: savedNode }) => {
        // A receiver in the flow under test is the one on the tested canvas.
        const node =
          (options.testRun?.flowId === savedNode.flowId && options.testRun.nodes.get(savedNode.id)) || savedNode;
        const receiverResourceId = this.context.resolveRunResourceId(node, hopOptions);
        const payload = structuredClone(input) as Record<string, unknown>;
        // A global flow sending into another resource's flow: the receiver acts on that resource, not with the
        // sender's resource details.
        if (receiverResourceId !== runResourceId) delete payload.resource;
        // The session start/stop or meter request of the run belongs to the resource it started for only.
        const sameResourceAsOrigin = receiverResourceId === origin.resourceId;
        const receiverOptions: FlowExecutionOptions = {
          ...hopOptions,
          lifecycleAttemptId: sameResourceAsOrigin ? origin.lifecycleAttemptId : undefined,
          lifecycleCandidateCancellation: sameResourceAsOrigin ? origin.lifecycleCandidateCancellation : undefined,
          metering: sameResourceAsOrigin ? origin.metering : undefined,
        };
        return this.processNode(
          flowRunId,
          node,
          { payload },
          transactionManager,
          resourceContextCache,
          receiverOptions,
        );
      }),
    );
  }

  /** A flow that waits for its repair has no nodes to start; the sender has to learn why nothing happened. */
  private async assertNoneStopped(target: LinkReceiverSearch, context: TransactionContext | undefined): Promise<void> {
    const names = await this.flowStore.findStoppedReceivers(target, context);
    if (names.length === 0) return;
    const list = names.map((name) => `"${name}"`).join(', ');
    throw new FlowExecutionError(`Cannot send to ${list}: the flow is stopped until it is repaired`);
  }

  /** The run's receiver budget; fails when starting `more` receivers would exceed it. */
  private assertLinkBudget(options: FlowExecutionOptions, more: number): { started: number } {
    const budget = options.linkBudget ?? { started: 0 };
    if (budget.started + more > MAX_LINK_RECEIVER_RUNS) {
      throw new FlowExecutionError(
        `A run may start at most ${MAX_LINK_RECEIVER_RUNS} receivers through links. Flows that send to each other in a loop are not allowed`,
      );
    }
    return budget;
  }

  /**
   * Runs the given trigger nodes. Nodes of different flows (several flows of one resource, several resources, global
   * flows) run side by side, each flow with its own run id and log, and are settled together like parallel branches of one flow.
   */
  public async startFlow(
    node: FlowNodeRecord | FlowNodeRecord[],
    data: NodeProcessingResult,
    transactionManager?: TransactionContext,
    resourceContextCache: Map<number, FlowResourceContext> = new Map(),
    options: FlowExecutionOptions = {},
  ): Promise<NodeProcessingResult[]> {
    const nodes = Array.isArray(node) ? node : [node];
    const flows = new Map<number, FlowNodeRecord[]>();
    for (const trigger of nodes) {
      flows.set(trigger.flowId, [...(flows.get(trigger.flowId) ?? []), trigger]);
    }

    return settleFlowBranches(
      [...flows.values()].map((flowNodes) =>
        this.runFlowNodes(flowNodes, data, transactionManager, resourceContextCache, options),
      ),
    );
  }

  protected async runFlowNodes(
    nodes: FlowNodeRecord[],
    data: NodeProcessingResult,
    transactionManager: TransactionContext | undefined,
    resourceContextCache: Map<number, FlowResourceContext>,
    options: FlowExecutionOptions,
  ): Promise<NodeProcessingResult[]> {
    return this.flowTimer.timeFlow(nodes[0].type, async () => {
      this.logger.debug(`Processing nodes: ${nodes.map((n) => `ID:${n.id} Type:${n.type}`).join(', ')}`);

      const flowRunId = `${randomBytes(3).toString('base64url').slice(0, 3)}-${randomBytes(3)
        .toString('base64url')
        .slice(0, 3)}-${randomBytes(3).toString('base64url').slice(0, 3)}`;
      const owner = { resourceId: nodes[0].resourceId, flowId: nodes[0].flowId };

      const testRunId = testRunIdOf(options);
      this.flowLogs.record({
        flowRunId,
        nodeId: null,
        ...owner,
        type: ResourceFlowLogType.FLOW_START,
        testRunId,
        ...(options.testRun
          ? { payload: () => ({ test: { id: testRunId, targetNodeId: options.testRun?.targetNodeId ?? null } }) }
          : {}),
      });

      // One receiver budget for the whole run, shared by every branch and link hop.
      const runOptions: FlowExecutionOptions = { ...options, linkBudget: options.linkBudget ?? { started: 0 } };
      let leafResults: NodeProcessingResult[];
      try {
        leafResults = await settleFlowBranches(
          nodes.map((node) => {
            return this.processNode(flowRunId, node, data, transactionManager, resourceContextCache, runOptions);
          }),
        );
        this.logger.log(`Successfully processed all ${nodes.length} flow nodes`);
      } catch (error) {
        this.logger.error(`Failed to process flow nodes`, error.stack);
        throw error;
      } finally {
        this.flowLogs.record({
          flowRunId,
          nodeId: null,
          ...owner,
          type: ResourceFlowLogType.FLOW_COMPLETED,
          testRunId,
        });
      }
      return leafResults;
    });
  }
}
