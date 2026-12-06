import type { LinkReceiverDto } from '@attraccess/react-query-client';
import type { FlowOwner } from '../../../flowOwner';

export interface LinkTarget {
  flowId: number;
  nodeId: string;
}

export interface LinkOutData {
  mode?: 'fixed' | 'byName';
  targets?: LinkTarget[];
  name?: string;
}

export type TargetStatus = 'ok' | 'dangling' | 'switchedOff';

export interface ResolvedTarget {
  target: LinkTarget;
  receiver?: LinkReceiverDto;
  status: TargetStatus;
}

const sameTarget = (receiver: LinkReceiverDto, target: LinkTarget) =>
  receiver.nodeId === target.nodeId && receiver.flowId === target.flowId;

/**
 * Looks each chosen target up among the receivers the flow can reach. A target that is not there was deleted (or is not
 * visible): the run fails at it, so it is shown as dangling. A target in a switched-off flow fails the run too.
 */
export function resolveTargets(targets: LinkTarget[], receivers: LinkReceiverDto[]): ResolvedTarget[] {
  return targets.map((target) => {
    const receiver = receivers.find((candidate) => sameTarget(candidate, target));
    if (!receiver) return { target, status: 'dangling' };
    return { target, receiver, status: receiver.flowEnabled ? 'ok' : 'switchedOff' };
  });
}

export type ReceiverGroupKey = 'thisResource' | 'global' | 'resources';

export interface ReceiverGroup {
  key: ReceiverGroupKey;
  receivers: LinkReceiverDto[];
}

/** A resource flow sees "This resource" and "Global flows"; a global flow "Global flows" and "Resources". */
export function groupReceivers(owner: FlowOwner, receivers: LinkReceiverDto[]): ReceiverGroup[] {
  const order: ReceiverGroupKey[] = owner.kind === 'resource' ? ['thisResource', 'global'] : ['global', 'resources'];
  return order
    .map((key) => ({
      key,
      receivers: receivers.filter((receiver) => (receiver.flowScope === 'global') === (key === 'global')),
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
  if ((data.mode ?? 'fixed') === 'byName') return !data.name?.trim();
  return (data.targets ?? []).length === 0;
}
