import {
  canLinkTo,
  LinkOutNodeDataSchema,
  ResourceFlowNodeType,
  type FlowNodeRecord,
} from '@attraccess/application-models';
import { Inject, Injectable } from '@nestjs/common';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from '../../../companion/companion-device.port';
import { isIpad } from '../../../companion/ipad';
import { COMPANION_PROVIDER } from '../../../devices/core-providers';
import { actionKeyOf, deviceRefOf } from '../../../devices/model/node-config';
import type { FailedFlowStep } from '../../flows/execution/flow-execution.types';
import { FLOW_GRAPH_STORE, type FlowGraphStore, type FlowWithCanvas } from '../../flows/flow-graph.port';

type Step = { node: FlowNodeRecord; canvas: FlowWithCanvas; resourceId: number };

/** An iPad that a stop locks. */
export type IpadLockedAtStop = { id: number; name: string };

/**
 * Which iPads the end of a session may lock: those of *Control device* nodes that lock one, anywhere behind the
 * "Usage stopped" triggers of the resource's own and the global flows, also behind links into other flows. Whether a
 * branch is taken is open until the flow runs, so every branch counts.
 */
@Injectable()
export class IpadStopLocks {
  constructor(
    @Inject(FLOW_GRAPH_STORE) private readonly flows: FlowGraphStore,
    @Inject(COMPANION_DEVICE_STORE) private readonly devices: CompanionDeviceStore,
  ) {}

  async find(resourceId: number): Promise<IpadLockedAtStop[]> {
    return this.ipadsOf(() => this.lockedDeviceIds(resourceId));
  }

  /**
   * A forced end takes place although its flow was cut off: the iPads that the failed steps or those behind them lock
   * get the lock with the session change `sessionChangeId`, as if those steps had worked.
   */
  async lockUnreached(
    resourceId: number,
    failedSteps: readonly FailedFlowStep[],
    sessionChangeId: string,
  ): Promise<void> {
    for (const { id } of await this.ipadsOf(() => this.lockedDeviceIds(resourceId, failedSteps)))
      await this.devices.setLocked(id, true, sessionChangeId);
  }

  private async ipadsOf(lockedDeviceIds: () => Promise<Set<string>>): Promise<IpadLockedAtStop[]> {
    const ipads = (await this.devices.listDevices()).filter(({ platform }) => isIpad(platform));
    if (ipads.length === 0) return [];
    const locked = await lockedDeviceIds();
    return ipads.filter(({ id }) => locked.has(String(id))).map(({ id, name }) => ({ id, name }));
  }

  /** `failed`: only these steps and what follows when they work, instead of everything that follows the triggers. */
  private async lockedDeviceIds(stoppedResourceId: number, failed?: readonly FailedFlowStep[]): Promise<Set<string>> {
    const globalFlows = await this.flows.loadEnabledGlobalCanvases();
    const ownFlows = new Map<number, Promise<FlowWithCanvas[]>>();
    const flowsOf = (resourceId: number) => {
      const loading = ownFlows.get(resourceId) ?? this.flows.loadEnabledResourceCanvases(resourceId);
      ownFlows.set(resourceId, loading);
      return loading;
    };
    const locked = new Set<string>();
    const seen = new Set<string>();
    const failedIds = new Set(failed?.map(({ node }) => node.id));
    const open: Step[] = [];
    if (failed) {
      for (const { node, resourceId } of failed) {
        const flows = node.resourceId === null ? globalFlows : await flowsOf(node.resourceId);
        const canvas = flows.find(({ flow }) => flow.id === node.flowId);
        if (canvas) open.push({ node, canvas, resourceId: resourceId ?? stoppedResourceId });
      }
    } else {
      const isStop = ({ type }: FlowNodeRecord) => type === ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED;
      const triggering = [...globalFlows, ...(await flowsOf(stoppedResourceId))];
      open.push(...triggering.flatMap((canvas) => stepsOf(canvas, stoppedResourceId, isStop)));
    }
    for (let step = open.pop(); step; step = open.pop()) {
      const { node, resourceId } = step;
      const key = `${node.id}@${resourceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const device = deviceLockedBy(node);
      if (device) locked.add(device);
      if (node.type === ResourceFlowNodeType.LINK_OUT) open.push(...(await this.receivers(step, globalFlows, flowsOf)));
      open.push(...stepsAfter(step, failedIds.has(node.id)));
    }
    return locked;
  }

  /** Where "Send to flow" goes on; flows that are switched off take nothing in. */
  private async receivers(
    { node, resourceId }: Step,
    globalFlows: FlowWithCanvas[],
    flowsOf: (resourceId: number) => Promise<FlowWithCanvas[]>,
  ): Promise<Step[]> {
    const link = LinkOutNodeDataSchema.safeParse(node.data);
    if (!link.success) return [];
    if (link.data.mode === 'byName') {
      const isReceiver = ({ type, data }: FlowNodeRecord) =>
        type === ResourceFlowNodeType.LINK_IN && data?.name === link.data.name;
      return (await flowsOf(resourceId)).flatMap((canvas) => stepsOf(canvas, resourceId, isReceiver));
    }
    const located = await this.flows.locateNodes(link.data.targets);
    const steps = await Promise.all(
      located
        .filter(({ flow }) => canLinkTo(node.resourceId, flow.resourceId))
        .map(async ({ nodeId, flow }) => {
          const candidates = flow.resourceId === null ? globalFlows : await flowsOf(flow.resourceId);
          return candidates.flatMap((canvas) =>
            stepsOf(canvas, flow.resourceId ?? resourceId, ({ id }) => id === nodeId),
          );
        }),
    );
    return steps.flat();
  }
}

const stepsOf = (canvas: FlowWithCanvas, resourceId: number, matches: (node: FlowNodeRecord) => boolean): Step[] =>
  canvas.canvas.nodes.filter(matches).map((node) => ({ node, canvas, resourceId }));

/** `onlyIfItWorks`: leaves out what the flow does when `node` fails. */
function stepsAfter({ node, canvas, resourceId }: Step, onlyIfItWorks: boolean): Step[] {
  const isNext = ({ source, sourceHandle }: FlowWithCanvas['canvas']['edges'][number]) =>
    source === node.id && !(onlyIfItWorks && sourceHandle === 'failure');
  const next = new Set(canvas.canvas.edges.filter(isNext).map(({ target }) => target));
  return stepsOf(canvas, resourceId, ({ id }) => next.has(id));
}

function deviceLockedBy({ type, data }: FlowNodeRecord): string | null {
  if (type !== ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL || !data) return null;
  const device = deviceRefOf(data);
  return device?.provider === COMPANION_PROVIDER && actionKeyOf(data) === 'lock' ? device.deviceId : null;
}
