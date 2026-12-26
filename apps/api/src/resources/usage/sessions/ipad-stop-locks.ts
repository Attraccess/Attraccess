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
    const ipads = (await this.devices.listDevices()).filter(({ platform }) => isIpad(platform));
    if (ipads.length === 0) return [];
    const locked = await this.lockedDeviceIds(resourceId);
    return ipads.filter(({ id }) => locked.has(String(id))).map(({ id, name }) => ({ id, name }));
  }

  private async lockedDeviceIds(stoppedResourceId: number): Promise<Set<string>> {
    const globalFlows = await this.flows.loadEnabledGlobalCanvases();
    const ownFlows = new Map<number, Promise<FlowWithCanvas[]>>();
    const flowsOf = (resourceId: number) => {
      const loading = ownFlows.get(resourceId) ?? this.flows.loadEnabledResourceCanvases(resourceId);
      ownFlows.set(resourceId, loading);
      return loading;
    };
    const locked = new Set<string>();
    const seen = new Set<string>();
    const open = [...globalFlows, ...(await flowsOf(stoppedResourceId))].flatMap((canvas) =>
      stepsOf(canvas, stoppedResourceId, ({ type }) => type === ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED),
    );
    for (let step = open.pop(); step; step = open.pop()) {
      const { node, canvas, resourceId } = step;
      const key = `${node.id}@${resourceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const device = deviceLockedBy(node);
      if (device) locked.add(device);
      if (node.type === ResourceFlowNodeType.LINK_OUT) open.push(...(await this.receivers(step, globalFlows, flowsOf)));
      const next = new Set(canvas.canvas.edges.filter(({ source }) => source === node.id).map(({ target }) => target));
      open.push(...stepsOf(canvas, resourceId, ({ id }) => next.has(id)));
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

function deviceLockedBy({ type, data }: FlowNodeRecord): string | null {
  if (type !== ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL || !data) return null;
  const device = deviceRefOf(data);
  return device?.provider === COMPANION_PROVIDER && actionKeyOf(data) === 'lock' ? device.deviceId : null;
}
