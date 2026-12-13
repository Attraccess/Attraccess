import type { z } from 'zod';
import type { Node } from '@xyflow/react';
import { canLinkTo, LinkOutNodeDataSchema, type LinkTarget } from '@attraccess/application-models';
import { ResourceFlowNodeType, type LinkReceiverDto } from '@attraccess/react-query-client';
import type { FlowOwner } from '../../../flowOwner';

export type { LinkTarget };

/** The node data of "Send to flow" as the editor holds it: every field may still be missing. */
export type LinkOutData = z.input<typeof LinkOutNodeDataSchema>;

export type TargetStatus = 'ok' | 'dangling' | 'stopped' | 'switchedOff';

export interface ResolvedTarget {
  target: LinkTarget;
  receiver?: LinkReceiverDto;
  status: TargetStatus;
}

const sameTarget = (receiver: LinkReceiverDto, target: LinkTarget) =>
  receiver.nodeId === target.nodeId && receiver.flowId === target.flowId;

/**
 * Looks each chosen target up among the receivers the flow can reach. A target that is not there was deleted (or is not
 * visible): the run fails at it, so it is shown as dangling. A target in a stopped or switched-off flow fails the run too.
 */
export function resolveTargets(targets: LinkTarget[], receivers: LinkReceiverDto[]): ResolvedTarget[] {
  return targets.map((target) => {
    const receiver = receivers.find((candidate) => sameTarget(candidate, target));
    if (!receiver) return { target, status: 'dangling' };
    if (receiver.flowStopped) return { target, receiver, status: 'stopped' };
    return { target, receiver, status: receiver.flowEnabled ? 'ok' : 'switchedOff' };
  });
}

/**
 * The receivers with those of the open flow taken from its canvas, saved or not: a receiver added there can be picked
 * before the flow is saved, and one deleted or renamed there is gone or renamed here too. The open flow's name and
 * state come from its saved receivers or, without any, from the owner's flow list.
 */
export function withCanvasReceivers(
  receivers: LinkReceiverDto[],
  owner: FlowOwner,
  canvasNodes: ReadonlyArray<Pick<Node, 'id' | 'type' | 'data'>>,
  openFlow: { name: string; enabled: boolean } | undefined,
): LinkReceiverDto[] {
  const saved = receivers.filter((receiver) => receiver.flowId === owner.flowId);
  const flow = saved[0] ? { name: saved[0].flowName, enabled: saved[0].flowEnabled } : openFlow;
  if (!flow) return receivers;
  const onCanvas = canvasNodes
    .filter((node) => node.type === ResourceFlowNodeType.LINK_IN)
    .map((node) => ({ node, name: typeof node.data?.name === 'string' ? node.data.name.trim() : '' }))
    .filter(({ name }) => name.length > 0)
    .map(({ node, name }): LinkReceiverDto => ({
      nodeId: node.id,
      name,
      flowId: owner.flowId,
      flowName: flow.name,
      flowEnabled: flow.enabled,
      // Saving what is on the canvas ends a stop.
      flowStopped: false,
      flowScope: owner.kind,
      resourceId: owner.kind === 'resource' ? owner.resourceId : null,
      resourceName: saved[0]?.resourceName ?? null,
    }));
  return [...receivers.filter((receiver) => receiver.flowId !== owner.flowId), ...onCanvas];
}

export type ReceiverGroupKey = 'thisResource' | 'global' | 'resources';

export interface ReceiverGroup {
  key: ReceiverGroupKey;
  receivers: LinkReceiverDto[];
}

/**
 * A resource flow sees "This resource" and "Global flows"; a global flow "Global flows" and "Resources". Receivers the
 * flow may not send to (another resource's, for a resource flow) are left out.
 */
export function groupReceivers(owner: FlowOwner, receivers: LinkReceiverDto[]): ReceiverGroup[] {
  const senderResourceId = owner.kind === 'resource' ? owner.resourceId : null;
  const reachable = receivers.filter((receiver) => canLinkTo(senderResourceId, receiver.resourceId ?? null));
  const order: ReceiverGroupKey[] = owner.kind === 'resource' ? ['thisResource', 'global'] : ['global', 'resources'];
  return order
    .map((key) => ({
      key,
      receivers: reachable.filter((receiver) => (receiver.flowScope === 'global') === (key === 'global')),
    }))
    .filter((group) => group.receivers.length > 0);
}

/** "Flow › Receiver"; a receiver of another resource names that resource first. */
export function receiverLabel(receiver: LinkReceiverDto, owner: FlowOwner): string {
  const flow = `${receiver.flowName} › ${receiver.name}`;
  const foreignResource = owner.kind === 'global' && receiver.resourceName;
  return foreignResource ? `${receiver.resourceName} › ${flow}` : flow;
}

/** Whether the node still lacks what it needs to run; the API refuses such a node on save as well. */
export function linkOutIncomplete(data: LinkOutData): boolean {
  return !LinkOutNodeDataSchema.safeParse(data).success;
}
