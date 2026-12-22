import type { DeviceAttention, DeviceDescription, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { loadLatestAppliedRevisions } from '../configuration/latest-applied';
import type { WagoConfigurationSnapshot } from '../configuration/model';
import { PLUGIN_CONTEXT } from '../controllers/model';
import { WagoService } from '../controllers/service';
import { diagnosticReferences } from '../diagnostics/service';
import { openWagoStorage, type WagoConfigurationRevisionRow, type WagoControllerRow } from '../storage';
import { controllerAttention } from './attention';
import { CC100_PRODUCT } from './cc100-picture';
import { describeController, partsOf } from './description';
import { findWagoFlowNodes, type WagoFlowNode } from './flow-nodes';
import { controllerHealth } from './health';
import { WagoLiveState } from './live/live-state.service';

/**
 * How long the flow nodes found for the notices are used again. A device is described before every control step and
 * read, where nobody looks at its notices; a page shows a changed flow this much later at most.
 */
export const FLOW_NODES_MAX_AGE_MS = 10_000;

type Revision = WagoConfigurationRevisionRow | null;
type NodesByController = ReadonlyMap<number, readonly WagoFlowNode[]>;

/** The controller a device ID names; null when no controller could have that ID. */
export function controllerIdOf(deviceId: string): number | null {
  const id = /^[1-9]\d*$/.test(deviceId) ? Number(deviceId) : NaN;
  return Number.isSafeInteger(id) ? id : null;
}

const channelsOf = (revision: Revision) =>
  revision ? (JSON.parse(revision.snapshot) as WagoConfigurationSnapshot).logicalChannels : [];

/** The claimed controllers, described as devices. */
@Injectable()
export class WagoControllersDirectory {
  private flowNodes: { at: number; nodes: Promise<NodesByController> } | null = null;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoLiveState) private readonly live: WagoLiveState,
  ) {}

  async list(): Promise<DeviceDescription[]> {
    const controllers = await openWagoStorage(this.context).controllers.find({
      where: { trustState: 'claimed' },
      orderBy: [{ field: 'name' }, { field: 'id' }],
    });
    return this.describeAll(controllers);
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const id = controllerIdOf(deviceId);
    const controller = id === null ? null : await openWagoStorage(this.context).controllers.get(id);
    if (controller?.trustState !== 'claimed') return null;
    return (await this.describeAll([controller]))[0];
  }

  private async describeAll(controllers: readonly WagoControllerRow[]): Promise<DeviceDescription[]> {
    if (!controllers.length) return [];
    const tables = openWagoStorage(this.context);
    const ids = controllers.map(({ id }) => id);
    const [applied, rejected, nodes] = await Promise.all([
      loadLatestAppliedRevisions(tables.configurationRevisions, ids),
      this.rejected(ids),
      this.nodes(),
    ]);
    const revisions = new Map(applied.map((revision) => [revision.controllerId, revision]));
    return controllers.map((controller) => {
      const { id } = controller;
      const revision = revisions.get(id) ?? null;
      const health = controllerHealth(id, this.live, this.wago);
      const attention = this.attentionOf(controller, revision, rejected.has(id), nodes.get(id) ?? []);
      return { ...describeController(controller, revision, health, attention), picture: { product: CC100_PRODUCT } };
    });
  }

  private attentionOf(
    { id, compatibilityError, controllerModel }: WagoControllerRow,
    revision: Revision,
    rejected: boolean,
    nodes: readonly WagoFlowNode[],
  ): DeviceAttention[] {
    const { faults } = this.wago.diagnostics.read(id);
    return controllerAttention(
      {
        controllerId: id,
        incompatible: !!compatibilityError,
        configuration: { rejected, appliedRevision: revision?.revision ?? null },
        faults: Object.entries(faults).map(([channelId, { code }]) => ({ channelId, code })),
        references: diagnosticReferences(nodes, channelsOf(revision)),
      },
      partsOf(revision, controllerModel),
    );
  }

  /** The controllers that rejected the last configuration published to them. */
  private async rejected(controllerIds: readonly number[]): Promise<Set<number>> {
    const { configurationRevisions } = openWagoStorage(this.context);
    const found = await Promise.all(
      controllerIds.map(async (controllerId) => {
        const refused = await configurationRevisions.aggregate('revision', { controllerId, state: 'rejected' });
        if (refused.max === null) return [];
        const latest = await configurationRevisions.aggregate('revision', { controllerId });
        return latest.max === refused.max ? [controllerId] : [];
      }),
    );
    return new Set(found.flat());
  }

  /** One lookup for every controller. A hint that cannot be worked out must not hide the device. */
  private async nodes(): Promise<NodesByController> {
    const known = this.flowNodes;
    if (known && Date.now() - known.at < FLOW_NODES_MAX_AGE_MS) return known.nodes;
    const nodes = findWagoFlowNodes(this.context).then(byController, (error): NodesByController => {
      this.context.logger.warn(`Could not check the flows that use WAGO controllers: ${String(error)}`);
      return new Map();
    });
    this.flowNodes = { at: Date.now(), nodes };
    return nodes;
  }
}

function byController(nodes: readonly WagoFlowNode[]): NodesByController {
  const found = new Map<number, WagoFlowNode[]>();
  for (const node of nodes) {
    const others = found.get(node.controllerId);
    if (others) others.push(node);
    else found.set(node.controllerId, [node]);
  }
  return found;
}
