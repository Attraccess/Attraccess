// Replaces one device by another in every flow that names it: a flow is changed as a whole or not at all, and only
// when everything it does with the device means the same on the other one. Running sessions and open editors are never
// changed underneath.
import { flowsOfResource, GLOBAL_FLOWS, NamedFlowsService } from '../named-flows.service';
import {
  healthIdentifierOf,
  isCustomDeviceProvider,
  MQTT_DEVICE_PROVIDER,
  ResourceHealthStatus,
} from '@attraccess/application-models';
import type { AuthenticatedUser, DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { MqttDeviceService } from '../../../devices/custom/mqtt-device.service';
import { deviceNodeKindOf } from '../../../devices/flow/device-node-kind';
import { auditActorOf } from '../../../audit/recorder/audit-event';
import {
  DEVICE_FLOW_LOOKUP,
  type DeviceFlowLookup,
  type SavedDeviceNode,
} from '../../../devices/directory/device-flow-lookup.port';
import { DeviceLookupService } from '../../../devices/directory/device-lookup.service';
import type { TransactionScope } from '../../../database/unit-of-work';
import { deviceKeyOf } from '../../../devices/directory/node-use';
import {
  actionKeyOf,
  eventKeyOf,
  labelOf,
  waitForOf,
  type Config,
  type DeviceRef,
} from '../../../devices/model/node-config';
import { replacementOf } from '../../../devices/model/replaced';
import { ResourceHealthService } from '../../health/resource-health.service';
import { USAGE_SESSION_STORE, type UsageSessionStore } from '../../usage/usage-session-store.port';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import { FLOW_EDIT_LEASE_STORE, type FlowEditLeaseStore } from '../edit-session/flow-edit-lease.port';
import { FLOW_GRAPH_STORE, type FlowGraphStore } from '../flow-graph.port';
import { convertNode, namesDevice, type Replacement } from './convert-node';
import { MatchesSchema, type MatchKind, type Matches } from './matches';
import { suggestion } from './suggest-matches';
import type {
  NamedReplacementDeviceDto,
  ReplaceDeviceDto,
  ReplacementConflictDto,
  ReplacementFlowDto,
  ReplacementMatchingDto,
  ReplacementOverviewDto,
  ReplacementReportDto,
} from './device-replacement.dto';

type Viewer = Pick<AuthenticatedUser, 'id' | 'effectivePermissions'> & Parameters<typeof auditActorOf>[0];
type Flow = SavedDeviceNode['flow'];

const stackOf = (error: unknown) => (error instanceof Error ? error.stack : String(error));

const entryOf = (
  { id, ...flow }: Flow,
  conflicts: ReplacementConflictDto[],
  status: ReplacementFlowDto['status'] = 'conflict',
): ReplacementFlowDto => ({ flowId: id, ...flow, status, conflicts });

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
const DELETED = flowConflict('deleted', 'The flow was deleted meanwhile.', 'Der Flow wurde inzwischen gelöscht.');
const FAILED = flowConflict(
  'failed',
  'The flow could not be changed. The log of the server says why.',
  'Der Flow konnte nicht geändert werden. Den Grund nennt das Protokoll des Servers.',
);
/** What passes by itself: another try can change the flow without anybody repairing it. */
const PASSING: readonly string[] = [EDITED, IN_USE, CHANGED].map(({ code }) => code);

const MESSAGE_DATA = flowConflict(
  'message_data',
  'A later step reads the data of the MQTT message or reply. The replacement device sends other data.',
  'Ein späterer Schritt liest die Daten der MQTT-Nachricht oder Antwort. Das Ersatzgerät sendet andere Daten.',
);

/** Which kind of thing of the device a saved node names, and by which key. */
function namedBy(type: string, data: Config): { kind: MatchKind; key: string } | null {
  const kind = deviceNodeKindOf(type);
  if (!kind || kind === 'health') return null;
  const isEvent = kind === 'event' || (kind === 'wait' && waitForOf(data) === 'event');
  const state = typeof data.state === 'string' ? data.state : null;
  const key = kind === 'control' ? actionKeyOf(data) : isEvent ? eventKeyOf(data) : state;
  if (!key) return null;
  return { kind: kind === 'control' ? 'actions' : isEvent ? 'events' : 'states', key };
}

/**
 * Whether another step reads `data` of what a node of an administrator's device found: the message of an event or the
 * reply to an action. A device of a plugin puts something else there.
 */
function readsMessage(nodes: readonly { type: string; data: Config }[], { from, to }: Replacement): boolean {
  if (!isCustomDeviceProvider(from.device.provider) || isCustomDeviceProvider(to.device.provider)) return false;
  const labels = nodes.flatMap(({ type, data }) => {
    if (!namesDevice({ type, data }, from.device)) return [];
    const named = namedBy(type, data);
    const label = labelOf(data);
    return named && named.kind !== 'states' && label ? [label] : [];
  });
  const text = JSON.stringify(nodes.map(({ data }) => data));
  // Labels are letters, digits, `-` and `_` only.
  return labels.some((label) => new RegExp(`(?<![A-Za-z0-9_-])${label}\\.data(?![A-Za-z0-9_-])`).test(text));
}

/** Something came in the way between the look at the flow and its write. */
class BlockedError extends Error {
  constructor(readonly conflicts: ReplacementConflictDto[]) {
    super('The flow must not be changed now.');
  }
}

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
    private readonly mqttDevices: MqttDeviceService,
    @Inject(DEVICE_FLOW_LOOKUP) private readonly deviceFlows: DeviceFlowLookup,
    @Inject(FLOW_GRAPH_STORE) private readonly graph: FlowGraphStore,
    @Inject(FLOW_EDIT_LEASE_STORE) private readonly leases: FlowEditLeaseStore,
    @Inject(USAGE_SESSION_STORE) private readonly sessions: UsageSessionStore,
  ) {}

  /** What a device page says about replacements. */
  async overview(device: DeviceRef, viewer: Viewer): Promise<ReplacementOverviewDto> {
    const [self, lists] = await Promise.all([
      this.lookup.find(device),
      Promise.all(this.lookup.registered().map((key) => this.lookup.listRecent(key))),
    ]);
    const named = (ref: DeviceRef, { name }: DeviceDescription): NamedReplacementDeviceDto => ({
      ...ref,
      name,
      providerName: this.lookup.nameOf(ref.provider),
    });
    // The device itself knows best what stands for it; what it stands for only the others know.
    const target = self.description && replacementOf(self.description);
    const by = target && (await this.lookup.find(target)).description;
    const replaces = lists.flatMap(({ provider, devices }) =>
      (devices ?? []).flatMap((description) => {
        const ref = replacementOf(description);
        const isThis = ref && deviceKeyOf(ref) === deviceKeyOf(device);
        return isThis ? [named({ provider: provider.key, deviceId: description.id }, description)] : [];
      }),
    );
    const replaced = [...(by ? [device] : []), ...replaces.map(({ provider, deviceId }) => ({ provider, deviceId }))];
    const pending = await Promise.all(replaced.map((from) => this.pending(from, viewer)));
    return {
      replacedBy: target && by ? named(target, by) : null,
      replaces,
      pending: pending.filter(
        (report) =>
          report !== null && (report.flows.length > 0 || report.hidden.converted > 0 || report.hidden.conflicts > 0),
      ) as ReplacementReportDto[],
    };
  }

  /** The flows still to change; null when one of the two devices went away since it was listed. */
  private async pending(from: DeviceRef, viewer: Viewer): Promise<ReplacementReportDto | null> {
    try {
      return await this.run(from, {}, viewer, false);
    } catch (error) {
      if (error instanceof ConflictException || error instanceof NotFoundException) return null;
      throw error;
    }
  }

  preview(from: DeviceRef, body: ReplaceDeviceDto, viewer: Viewer): Promise<ReplacementReportDto> {
    return this.run(from, body, viewer, false);
  }

  async apply(from: DeviceRef, body: ReplaceDeviceDto, viewer: Viewer): Promise<ReplacementReportDto> {
    try {
      return await this.run(from, body, viewer, true);
    } finally {
      this.lookup.forgetRecent();
    }
  }

  /** What of this device flows use, and what of the other one each probably is. */
  async matching(from: DeviceRef, body: ReplaceDeviceDto): Promise<ReplacementMatchingDto> {
    const replacement = await this.replacement(from, body);
    const definition =
      from.provider === MQTT_DEVICE_PROVIDER ? (await this.mqttDevices.record(from.deviceId))?.definition : undefined;
    const source = {
      description: replacement.from.description,
      definition,
      topic: replacement.to.description.mqttAddress?.topic,
    };
    const used = new Map<string, ReplacementMatchingDto['used'][number]>();
    for (const { type, data } of await this.deviceFlows.findDeviceNodes(from)) {
      const named = namedBy(type, data ?? {});
      if (!named || used.has(`${named.kind} ${named.key}`)) continue;
      const { entry, match } = suggestion(named.kind, named.key, source, { description: replacement.to.description });
      used.set(`${named.kind} ${named.key}`, {
        ...named,
        name: entry?.name ?? { en: named.key, de: named.key },
        ...(entry && 'unit' in entry ? { unit: (entry as { unit?: string | null }).unit ?? null } : {}),
        ...(match ? { suggestion: match } : {}),
      });
    }
    return { used: [...used.values()] };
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
    let matches: Matches | undefined;
    if (body.matches) {
      const parsed = MatchesSchema.safeParse(body.matches);
      if (!parsed.success) throw new BadRequestException('The matches cannot be read.');
      matches = parsed.data;
    }
    return {
      from: { device: from, description: source.description },
      to: { device: { provider: to.provider, deviceId: to.deviceId }, description: target.description },
      parts,
      matches,
      dropIgnoreConnectionLoss: body.dropIgnoreConnectionLoss === true,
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
      waiting: 0,
    };
    const startedAt = new Date();
    const changedResources = new Set<number>();
    // One after another: each flow is written on its own, and a device with many flows must not flood the database.
    for (const flow of flows.values()) {
      const entry = await this.flow(flow, replacement, viewer, write).catch((error: unknown) => {
        this.logger.error(`Flow ${flow.id} could not be changed to another device`, stackOf(error));
        return entryOf(flow, [FAILED]);
      });
      if (entry.conflicts.some(({ code }) => PASSING.includes(code))) report.waiting += 1;
      if (entry.status === 'converted' && flow.resourceId !== null) changedResources.add(flow.resourceId);
      if (await this.isVisible(flow, viewer)) report.flows.push(entry);
      else report.hidden[entry.status === 'conflict' ? 'conflicts' : 'converted'] += 1;
    }
    for (const resourceId of changedResources) {
      await this.moveHealth(resourceId, replacement, startedAt, viewer).catch((error: unknown) =>
        this.logger.error(`The health of resource ${resourceId} still names the replaced device`, stackOf(error)),
      );
    }
    return report;
  }

  /** What was changed is reported in any case: a flow nobody can say is visible is only counted. */
  private async isVisible({ resourceId }: Flow, viewer: Viewer): Promise<boolean> {
    if (resourceId === null) return true;
    return this.visibility.canSee(viewer, resourceId).catch((error: unknown) => {
      this.logger.error(`Nobody can say whether resource ${resourceId} is visible`, stackOf(error));
      return false;
    });
  }

  /** What stands in the way of a flow for a while; with `scope`, as that transaction sees it. */
  private async blockedBy({ id, resourceId }: Flow, scope?: TransactionScope): Promise<ReplacementConflictDto[]> {
    const blocked: ReplacementConflictDto[] = [];
    if (await this.leases.read(id, new Date(), scope)) blocked.push(EDITED);
    // A global flow belongs to no resource, and nothing says which ones its device serves.
    if (resourceId !== null && (await this.sessions.countActiveSessions(resourceId, scope)) > 0) blocked.push(IN_USE);
    return blocked;
  }

  private async flow(
    flow: Flow,
    replacement: Replacement,
    viewer: Viewer,
    write: boolean,
  ): Promise<ReplacementFlowDto> {
    const { id: flowId, resourceId } = flow;
    if (flow.stopped) return entryOf(flow, [STOPPED]);
    const blocked = await this.blockedBy(flow);
    const canvas = await this.graph.loadCanvas(flowId);
    const nodes = canvas.nodes.map((node) => {
      const data = (node.data ?? {}) as Record<string, unknown>;
      if (!namesDevice({ type: node.type, data }, replacement.from.device)) return { node, converted: null };
      return { node, converted: convertNode({ type: node.type, data }, replacement) };
    });
    const conflicts = nodes.flatMap(({ node, converted }) =>
      converted && 'conflict' in converted ? [{ nodeId: node.id, nodeType: node.type, ...converted.conflict }] : [],
    );
    const plain = canvas.nodes.map(({ type, data }) => ({ type, data: (data ?? {}) as Config }));
    const message = readsMessage(plain, replacement) ? [MESSAGE_DATA] : [];
    if (blocked.length || conflicts.length || message.length)
      return entryOf(flow, [...blocked, ...message, ...conflicts]);
    if (!write) return entryOf(flow, [], 'convertible');

    const next = {
      nodes: nodes.map(({ node, converted }) => ({
        ...node,
        data: converted && 'data' in converted ? converted.data : node.data,
      })),
      edges: canvas.edges,
    };
    try {
      const owner = resourceId === null ? GLOBAL_FLOWS : flowsOfResource(resourceId);
      // Looked at again within the write: a session or an edit may have begun since.
      await this.namedFlows.rewriteCanvas(owner, flowId, canvas, next, auditActorOf(viewer), async (scope) => {
        const begun = await this.blockedBy(flow, scope);
        if (begun.length) throw new BlockedError(begun);
      });
    } catch (error) {
      if (error instanceof BlockedError) return entryOf(flow, error.conflicts);
      if (error instanceof ConflictException) return entryOf(flow, [CHANGED]);
      if (error instanceof NotFoundException) return entryOf(flow, [DELETED]);
      throw error;
    }
    return entryOf(flow, [], 'converted');
  }

  /**
   * Once no flow of the resource names the old device, nothing reports its health any more: the entry would stay as it
   * is for ever. A fault only goes with it when the new device is known to be reachable. Otherwise the new device takes
   * it over, and the same flow that would report a fault of it clears it: the first health a moved health node finds
   * counts (`DeviceTriggerService`), so "reachable" ends the fault whenever it comes.
   */
  private async moveHealth(
    resourceId: number,
    { from, to }: Replacement,
    startedAt: Date,
    viewer: Viewer,
  ): Promise<void> {
    const identifier = healthIdentifierOf(from.device.provider, from.device.deviceId);
    const old = (await this.health.listForResource(resourceId)).find((entry) => entry.identifier === identifier);
    if (!old || (await this.isNamedIn(resourceId, from.device))) return;
    if (old.status === ResourceHealthStatus.UNHEALTHY) {
      const { description } = await this.lookup.find(to.device);
      const next = healthIdentifierOf(to.device.provider, to.device.deviceId);
      // The changed flow may have reported the new device by now, and it knows better.
      const isReported = (await this.health.listForResource(resourceId)).some(
        (entry) => entry.identifier === next && new Date(entry.lastReportedAt) >= startedAt,
      );
      if (description?.health.state !== 'reachable' && !isReported) {
        await this.health.reportHealth({
          resourceId,
          identifier: next,
          status: old.status,
          reason: old.reason,
          source: old.source,
          auditOrigin: auditActorOf(viewer),
        });
      }
    }
    await this.health.clearEntry(resourceId, old.id, auditActorOf(viewer));
  }

  /** Whether a flow of the resource still uses the device, also one that is off or stopped, or reports its health. */
  private async isNamedIn(resourceId: number, device: DeviceRef): Promise<boolean> {
    if ((await this.deviceFlows.findDeviceNodes({ ...device, resourceId })).length > 0) return true;
    return (await this.graph.loadEnabledResourceCanvases(resourceId)).some(({ canvas }) =>
      canvas.nodes.some(({ type, data }) => namesDevice({ type, data: data ?? {} }, device)),
    );
  }
}
