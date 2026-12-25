// Replaces one device by another in every flow that names it: a flow is changed as a whole or not at all, and only
// when everything it does with the device means the same on the other one. Running sessions and open editors are never
// changed underneath.
import { flowsOfResource, GLOBAL_FLOWS, NamedFlowsService } from '../named-flows.service';
import { healthIdentifierOf } from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { auditActorOf } from '../../../audit/recorder/audit-event';
import {
  DEVICE_FLOW_LOOKUP,
  type DeviceFlowLookup,
  type SavedDeviceNode,
} from '../../../devices/directory/device-flow-lookup.port';
import { DeviceLookupService } from '../../../devices/directory/device-lookup.service';
import { deviceKeyOf } from '../../../devices/directory/node-use';
import type { DeviceRef } from '../../../devices/model/node-config';
import { replacementOf } from '../../../devices/model/replaced';
import { ResourceHealthService } from '../../health/resource-health.service';
import { USAGE_SESSION_STORE, type UsageSessionStore } from '../../usage/usage-session-store.port';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import { FLOW_EDIT_LEASE_STORE, type FlowEditLeaseStore } from '../edit-session/flow-edit-lease.port';
import { FLOW_GRAPH_STORE, type FlowGraphStore } from '../flow-graph.port';
import { convertNode, namesDevice, type Replacement } from './convert-node';
import type {
  NamedReplacementDeviceDto,
  ReplaceDeviceDto,
  ReplacementConflictDto,
  ReplacementFlowDto,
  ReplacementOverviewDto,
  ReplacementReportDto,
} from './device-replacement.dto';

type Viewer = Pick<AuthenticatedUser, 'id' | 'effectivePermissions'> & Parameters<typeof auditActorOf>[0];
type Flow = SavedDeviceNode['flow'];

const flowConflict = (code: string, en: string, de: string): ReplacementConflictDto => ({
  nodeId: null,
  nodeType: null,
  code,
  text: { en, de },
});

const STOPPED = flowConflict(
  'stopped',
  'The flow is stopped and waits for its repair.',
  'Der Flow ist angehalten und wartet auf seine Reparatur.',
);
const EDITED = flowConflict(
  'being_edited',
  'Somebody is editing the flow. Try again when they are done.',
  'Jemand bearbeitet den Flow. Versuchen Sie es erneut, wenn die Bearbeitung beendet ist.',
);
const IN_USE = flowConflict(
  'session_running',
  'The resource is in use. Try again when the session is over.',
  'Die Ressource wird gerade benutzt. Versuchen Sie es erneut, wenn die Sitzung beendet ist.',
);
const CHANGED = flowConflict('changed', 'The flow changed meanwhile.', 'Der Flow wurde inzwischen geändert.');

const unavailable = () =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message: 'Both devices have to be known to replace one by the other.',
    text: {
      en: 'Both devices have to be known to replace one by the other.',
      de: 'Um das eine Gerät durch das andere zu ersetzen, müssen beide bekannt sein.',
    },
  });

/** The part mapping of the way back: who stands for the other one says which part is which. */
const inverted = (parts: Readonly<Record<string, string>> = {}): Record<string, string> =>
  Object.fromEntries(Object.entries(parts).map(([from, to]) => [to, from]));

@Injectable()
export class DeviceReplacementService {
  private readonly logger = new Logger(DeviceReplacementService.name);

  constructor(
    private readonly lookup: DeviceLookupService,
    private readonly namedFlows: NamedFlowsService,
    private readonly visibility: ResourceListVisibilityService,
    private readonly health: ResourceHealthService,
    @Inject(DEVICE_FLOW_LOOKUP) private readonly deviceFlows: DeviceFlowLookup,
    @Inject(FLOW_GRAPH_STORE) private readonly graph: FlowGraphStore,
    @Inject(FLOW_EDIT_LEASE_STORE) private readonly leases: FlowEditLeaseStore,
    @Inject(USAGE_SESSION_STORE) private readonly sessions: UsageSessionStore,
  ) {}

  /** What a device page says about replacements. */
  async overview(device: DeviceRef, viewer: Viewer): Promise<ReplacementOverviewDto> {
    const all = (await Promise.all(this.lookup.registered().map((key) => this.lookup.list(key)))).flatMap(
      ({ provider, devices }) =>
        (devices ?? []).map((description) => ({
          device: { provider: provider.key, deviceId: description.id },
          description,
        })),
    );
    const byKey = new Map(all.map((entry) => [deviceKeyOf(entry.device), entry]));
    const named = ({ device: ref, description }: (typeof all)[number]): NamedReplacementDeviceDto => ({
      ...ref,
      name: description.name,
      providerName: this.lookup.nameOf(ref.provider),
    });
    const self = byKey.get(deviceKeyOf(device));
    const target = self && replacementOf(self.description);
    const by = target ? byKey.get(deviceKeyOf(target)) : undefined;
    const replaced = all.filter(({ description }) => {
      const ref = replacementOf(description);
      return ref && deviceKeyOf(ref) === deviceKeyOf(device);
    });
    const pairs = [...(by && self ? [self] : []), ...replaced];
    const pending = await Promise.all(pairs.map(({ device: from }) => this.run(from, {}, viewer, false)));
    return {
      replacedBy: by ? named(by) : null,
      replaces: replaced.map(named),
      pending: pending.filter(({ flows, hidden }) => flows.length || hidden.converted || hidden.conflicts),
    };
  }

  preview(from: DeviceRef, body: ReplaceDeviceDto, viewer: Viewer): Promise<ReplacementReportDto> {
    return this.run(from, body, viewer, false);
  }

  apply(from: DeviceRef, body: ReplaceDeviceDto, viewer: Viewer): Promise<ReplacementReportDto> {
    return this.run(from, body, viewer, true);
  }

  private async replacement(from: DeviceRef, body: ReplaceDeviceDto): Promise<Replacement> {
    const source = await this.lookup.find(from);
    if (!source.description) throw unavailable();
    const declared = source.description.replacedBy;
    const to = body.to ?? (declared && { provider: declared.provider, deviceId: declared.deviceId });
    if (!to) throw new NotFoundException('Nothing stands for this device.');
    const target = await this.lookup.find(to);
    if (!target.description || deviceKeyOf(to) === deviceKeyOf(from)) throw unavailable();
    const back = target.description.replacedBy;
    const parts =
      body.parts ??
      (declared && deviceKeyOf(to) === deviceKeyOf(declared) ? declared.parts : undefined) ??
      (back && deviceKeyOf(back) === deviceKeyOf(from) ? inverted(back.parts) : {}) ??
      {};
    return {
      from: { device: from, description: source.description },
      to: { device: { provider: to.provider, deviceId: to.deviceId }, description: target.description },
      parts,
    };
  }

  private async run(
    from: DeviceRef,
    body: ReplaceDeviceDto,
    viewer: Viewer,
    write: boolean,
  ): Promise<ReplacementReportDto> {
    const replacement = await this.replacement(from, body);
    const flows = new Map<number, Flow>();
    for (const { flow } of await this.deviceFlows.findDeviceNodes(from)) flows.set(flow.id, flow);
    const report: ReplacementReportDto = {
      from: replacement.from.device,
      to: replacement.to.device,
      flows: [],
      hidden: { converted: 0, conflicts: 0 },
    };
    // One after another: each flow is written on its own, and a device with many flows must not flood the database.
    for (const flow of flows.values()) {
      const entry = await this.flow(flow, replacement, viewer, write);
      if (flow.resourceId === null || (await this.visibility.canSee(viewer, flow.resourceId))) report.flows.push(entry);
      else report.hidden[entry.status === 'conflict' ? 'conflicts' : 'converted'] += 1;
    }
    return report;
  }

  private async flow(
    flow: Flow,
    replacement: Replacement,
    viewer: Viewer,
    write: boolean,
  ): Promise<ReplacementFlowDto> {
    const { id: flowId, name, scope, resourceId, resourceName } = flow;
    const entry = { flowId, name, scope, resourceId, resourceName };
    const refused = (conflicts: ReplacementConflictDto[]): ReplacementFlowDto => ({
      ...entry,
      status: 'conflict',
      conflicts,
    });
    if (flow.stopped) return refused([STOPPED]);
    const blocked: ReplacementConflictDto[] = [];
    if (await this.leases.read(flowId, new Date())) blocked.push(EDITED);
    if (resourceId !== null && (await this.sessions.countActiveSessions(resourceId)) > 0) blocked.push(IN_USE);
    const canvas = await this.graph.loadCanvas(flowId);
    const nodes = canvas.nodes.map((node) => {
      const data = (node.data ?? {}) as Record<string, unknown>;
      if (!namesDevice({ type: node.type, data }, replacement.from.device)) return { node, converted: null };
      return { node, converted: convertNode({ type: node.type, data }, replacement) };
    });
    const conflicts = nodes.flatMap(({ node, converted }) =>
      converted && 'conflict' in converted ? [{ nodeId: node.id, nodeType: node.type, ...converted.conflict }] : [],
    );
    if (blocked.length || conflicts.length) return refused([...blocked, ...conflicts]);
    if (!write) return { ...entry, status: 'convertible', conflicts: [] };

    const next = {
      nodes: nodes.map(({ node, converted }) => ({
        ...node,
        data: converted && 'data' in converted ? converted.data : node.data,
      })),
      edges: canvas.edges,
    };
    try {
      const owner = resourceId === null ? GLOBAL_FLOWS : flowsOfResource(resourceId);
      await this.namedFlows.rewriteCanvas(owner, flowId, canvas, next, auditActorOf(viewer));
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      return refused([CHANGED]);
    }
    if (resourceId !== null) await this.clearOldHealth(resourceId, replacement.from.device, viewer);
    return { ...entry, status: 'converted', conflicts: [] };
  }

  /** The health entry of the old device would stay as it was for ever: nothing reports it any more. */
  private async clearOldHealth(resourceId: number, { provider, deviceId }: DeviceRef, viewer: Viewer): Promise<void> {
    const identifier = healthIdentifierOf(provider, deviceId);
    for (const entry of await this.health.listForResource(resourceId)) {
      if (entry.identifier !== identifier) continue;
      await this.health
        .clearEntry(resourceId, entry.id, auditActorOf(viewer))
        .catch((error) => this.logger.warn(`The health entry "${identifier}" was not cleared: ${error}`));
    }
  }
}
