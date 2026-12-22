import { Logger } from '@nestjs/common';
import type { FlowNodeRecord } from '@attraccess/application-models';
import { getPluginFlowNode, getPluginFlowNodeOwner } from '../../../plugin-system/flows/node-registry';
import type { NodeProcessingResult } from '../node-executors';
import type { FlowTriggerStore } from '../flow-trigger-store.port';

/** Starts the flows of plugin trigger nodes and preserves the order of the lookups. */
export class FlowTriggerDispatcher {
  private pluginFlowLookupQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: Pick<FlowTriggerStore, 'findPluginTriggerPage' | 'findTestTriggerNodes'>,
    private readonly startFlow: (
      nodes: FlowNodeRecord | FlowNodeRecord[],
      data: NodeProcessingResult,
    ) => Promise<NodeProcessingResult[]>,
    private readonly logger: Logger,
  ) {}

  public async triggerPluginFlows(
    pluginName: string,
    nodeType: string,
    matches: (config: Record<string, unknown>, nodeId: string) => boolean,
    payload: object,
  ): Promise<void> {
    const definition = getPluginFlowNode(nodeType);
    if (
      !nodeType.startsWith(`plugin.${pluginName}.`) ||
      !definition?.isInput ||
      getPluginFlowNodeOwner(nodeType) !== pluginName
    ) {
      throw new Error(`Plugin flow node type "${nodeType}" is not a registered trigger node.`);
    }

    const pageSize = 100;
    const concurrency = 10;
    const startMatching = async (nodes: FlowNodeRecord[]) => {
      for (let offset = 0; offset < nodes.length; offset += concurrency) {
        await Promise.allSettled(
          nodes.slice(offset, offset + concurrency).map(async (node) => {
            let isMatch: boolean;
            try {
              isMatch = matches(node.data as Record<string, unknown>, node.id);
            } catch (error) {
              this.logger.error(
                `Failed to match plugin flow trigger node ID: ${node.id} (Type: ${nodeType})`,
                error instanceof Error ? error.stack : undefined,
              );
              return;
            }

            if (isMatch) {
              await this.startFlow(node, { payload });
            }
          }),
        );
      }
    };

    let lastId: string | undefined;
    for (;;) {
      const nodes = await this.queuedPluginFlowLookup(() =>
        this.store.findPluginTriggerPage(nodeType, lastId, pageSize),
      );

      if (nodes.length > 0) {
        lastId = nodes[nodes.length - 1].id;
        await startMatching(nodes);
      }
      if (nodes.length < pageSize) break;
    }
    // A test of an unsaved canvas listens with the trigger nodes it holds.
    await startMatching(await this.store.findTestTriggerNodes(nodeType));
  }

  private queuedPluginFlowLookup(lookup: () => Promise<FlowNodeRecord[]>): Promise<FlowNodeRecord[]> {
    const queued = this.pluginFlowLookupQueue.then(lookup, lookup);
    this.pluginFlowLookupQueue = queued.then(
      () => undefined,
      () => undefined,
    );
    return queued;
  }
}
