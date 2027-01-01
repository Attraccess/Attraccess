import { commandActionError, type CommandChannel } from '../../channel-behavior';
import type { WagoFlowNode } from './flow-nodes';

/** One channel a flow node uses, and what is wrong about that. */
export type FlowReference = Pick<WagoFlowNode, 'resourceId' | 'flowId' | 'flowName'> & {
  channelId: string;
  /** No such channel, or a command that its execution would refuse. */
  invalid: boolean;
  /** Another resource or global flow commands the same channel. */
  conflict: boolean;
};

/** Commands conflict between flows, also between two flows of one resource. */
function referenceOwner(node: { resourceId: number | null; flowId?: number | null }): string {
  return node.flowId != null ? `flow ${node.flowId}` : `resource ${node.resourceId}`;
}

/** Every channel each device node uses. A node about the controller itself has none. */
export function flowReferences(
  nodes: ReadonlyArray<Pick<WagoFlowNode, 'resourceId' | 'flowId' | 'flowName' | 'channelIds' | 'control' | 'action'>>,
  /** The applied configuration's channels, disabled ones included. */
  channels: Array<CommandChannel & { id: string }>,
): FlowReference[] {
  const channelsById = new Map(channels.map((channel) => [channel.id, channel]));
  return nodes.flatMap((node) =>
    node.channelIds.map((channelId) => {
      const { control, flowId, flowName, resourceId } = node;
      return {
        resourceId,
        flowId,
        flowName,
        channelId,
        // A control node is invalid exactly when its execution would be refused (same rule as the command handler).
        invalid: control
          ? commandActionError(channelsById.get(channelId), node.action) !== null
          : !channelsById.has(channelId),
        // Nodes without a channel share nothing.
        conflict:
          control &&
          channelId !== '' &&
          nodes.some(
            (other) =>
              other.control && referenceOwner(other) !== referenceOwner(node) && other.channelIds.includes(channelId),
          ),
      };
    }),
  );
}
