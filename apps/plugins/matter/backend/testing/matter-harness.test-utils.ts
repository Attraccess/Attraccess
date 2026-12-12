// The plugin's services on in-memory plugin storage and a scripted sidecar that holds the fabric and its devices, with
// an audit log that stores and answers like the host's.
import type { DeviceFacts, NodeHealth, OperationResponse } from '@attraccess/matter-contract';
import {
  createInMemoryPluginStorage,
  type PluginAuditEntry,
  type PluginAuditEvent,
  type PluginAuditQuery,
  type PluginContext,
  type PluginNotificationRequest,
} from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import type { PluginBleContext } from '@attraccess/plugins-backend-sdk';
import type { BleChannelFactory } from '../ble/channel';
import { MatterBleService } from '../ble/service';
import { MatterBatteryNotifier } from '../battery/notifier.service';
import { MatterBatterySettingsService } from '../battery/settings.service';
import { MatterDeviceOverviewService } from '../devices/overview.service';
import type { ConnectionStatus } from '../client/connection';
import { SidecarRequestError, SidecarUnavailableError } from '../client/errors';
import type { StreamEvent } from '../client/event-stream';
import { MatterCommandAuditService } from '../commands/audit.service';
import { MatterCommandService } from '../commands/command.service';
import { MatterEndpointReadService } from '../commands/read.service';
import { MatterCommandRegistry } from '../commands/registry';
import { MatterCommissioningService, type CommissioningTiming } from '../commissioning/commissioning.service';
import { MatterOperationGate } from '../commissioning/operation-gate';
import { MatterNodeRemovalService } from '../commissioning/removal.service';
import { MatterNodeSharingService } from '../commissioning/sharing.service';
import type { MatterConnectionService } from '../connection/connection.service';
import { DeviceAuditService } from '../devices/audit.service';
import { MatterChangeBus } from '../devices/change-bus';
import { MatterDeviceEventService } from '../devices/device-events.service';
import { MatterHistoryService } from '../devices/history.service';
import { MatterIngestionService } from '../devices/ingestion.service';
import { MatterLabelService } from '../devices/label.service';
import { MatterDeviceReadService, type SidecarEndpoint, type SidecarNode } from '../devices/live.service';
import { MatterObservedValues } from '../devices/observed.service';
import { MatterRecoveryService } from '../devices/recovery.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { MatterDeviceWatchService } from '../flow/device-watch.service';
import { MatterStateReadService } from '../flow/state-read.service';
import { MatterStateSchemaService } from '../flow/state-schema.service';
import { MatterFlowTriggerService } from '../flow/trigger.service';
import { MatterStateWaitService } from '../flow/wait.service';
import { MatterFabricService } from '../fabric/fabric.service';
import { matterStorage } from '../plugin-storage/access';
import { MATTER_STORAGE } from '../plugin-storage/tables';
import type { MatterStorageService, StorageStatus } from '../storage/service';

export const ADMIN = { userId: 7, authenticationMethod: 'session' as const };
export const FABRIC_ID = '4242';

export function endpoint(
  endpointId: number,
  clusterIds: number[] = [0x0006],
  extra: Partial<SidecarEndpoint> = {},
): SidecarEndpoint {
  return {
    endpointId,
    parentEndpointId: endpointId === 0 ? null : 0,
    deviceTypes: [{ deviceTypeId: 0x010a, revision: 3 }],
    clusters: clusterIds.map((clusterId) => ({
      clusterId,
      role: 'server' as const,
      revision: 1,
      featureMap: 0,
      attributeIds: [0, 1],
      acceptedCommandIds: [0, 1, 2],
    })),
    bridged: null,
    label: null,
    labelWritable: endpointId === 0,
    labels: [],
    ...extra,
  };
}

export function node(nodeId: string, extra: Partial<SidecarNode> = {}): SidecarNode {
  return {
    nodeId,
    reachable: true,
    vendorId: 4_874,
    productId: 1,
    vendorName: 'Acme',
    productName: 'Plug',
    serialNumber: `SN-${nodeId}`,
    uniqueId: `U-${nodeId}`,
    nodeLabel: `Plug ${nodeId}`,
    labelWritable: true,
    hardwareVersion: 1,
    softwareVersion: 3,
    softwareVersionString: '1.0.3',
    attestation: { status: 'verified', checkedAt: '2026-10-29T10:00:00.000Z' },
    observedAt: '2026-10-29T10:00:00.000Z',
    endpoints: [endpoint(0, [0x0028]), endpoint(1, [0x0006, 0x0008])],
    administrators: [{ fabricIndex: 1, vendorId: 0xfff1, fabricLabel: 'Attraccess', isOwn: true }],
    ...extra,
  };
}

export function health(nodeId: string, extra: Partial<NodeHealth> = {}): NodeHealth {
  const now = new Date().toISOString();
  return {
    fabricId: FABRIC_ID,
    nodeId,
    connectionState: 'connected',
    subscriptionActive: true,
    maxIntervalSec: 60,
    intermittent: false,
    icd: null,
    lastReportAt: now,
    lastAliveAt: now,
    maxEventNumber: null,
    reason: 'subscription_established',
    changedAt: now,
    state: 'reachable',
    stateSince: now,
    fault: null,
    ...extra,
  };
}

export const facts = (extra: Partial<DeviceFacts> = {}): DeviceFacts => ({
  uniqueId: 'U-5',
  nodeLabel: 'Plug 5',
  vendorName: 'Acme',
  productName: 'Plug',
  serialNumber: 'SN-5',
  ...extra,
});

type Options = { params?: Record<string, string>; body?: Record<string, unknown> };
type Attribute = OperationResponse<'nodes.state.get'>['attributes'][number];

/** The connection the services see, answering from the devices it holds. */
export class FakeMatter {
  state: ConnectionStatus['state'] = 'connected';
  fabricId: string | null = FABRIC_ID;
  storageAttached = true;
  /** Plain HTTP to another machine: the plugin itself refuses to send or receive codes over it. */
  insecureTransport = false;
  /** Whether the sidecar offers the `commands` family. */
  commandsAvailable = true;
  nodes: SidecarNode[] = [];
  readonly health = new Map<string, NodeHealth>();
  readonly attributes = new Map<string, Attribute[]>();
  /** Overrides of single operations. */
  handlers: Record<string, (options: Options) => unknown> = {};
  readonly requests: { operation: string; options: Options }[] = [];
  readonly streamInstanceId = randomUUID();
  private readonly events = new Set<(event: StreamEvent) => void>();
  private readonly states = new Set<(status: ConnectionStatus) => void>();
  private readonly reconciles = new Set<(reason: string) => void>();

  status(): ConnectionStatus {
    return {
      state: this.state,
      insecureTransport: this.insecureTransport,
      since: new Date().toISOString(),
      capabilities: { capabilities: [{ family: 'commands', defined: true, available: this.commandsAvailable }] },
    } as unknown as ConnectionStatus;
  }
  onEvent(handler: (event: StreamEvent) => void) {
    this.events.add(handler);
    return () => this.events.delete(handler);
  }
  onStateChange(handler: (status: ConnectionStatus) => void) {
    this.states.add(handler);
    return () => this.states.delete(handler);
  }
  onReconciliationRequired(handler: (reason: string) => void) {
    this.reconciles.add(handler);
    return () => this.reconciles.delete(handler);
  }
  /** The stream cannot resume: what is known must be read again. */
  loseStream() {
    for (const handler of this.reconciles) handler('gap');
  }
  streamCursor() {
    return null;
  }
  /** Where a channel (storage, Bluetooth) would connect; tests replace the channel itself. */
  channelTarget() {
    return { url: 'http://sidecar.test:5580', headers: () => ({}), tls: {} };
  }

  setState(state: ConnectionStatus['state']) {
    this.state = state;
    for (const handler of this.states) handler(this.status());
  }
  emit(type: string, payload: unknown) {
    const event = { type, payload, streamInstanceId: this.streamInstanceId };
    for (const handler of this.events) handler({ event, cursor: `${this.streamInstanceId}.1` } as never);
  }

  sent(operation: string) {
    return this.requests.filter((request) => request.operation === operation).map((request) => request.options);
  }

  async request(operation: string, options: Options = {}): Promise<never> {
    this.requests.push({ operation, options });
    if (this.state !== 'connected') throw new SidecarUnavailableError('The Matter sidecar is not connected.');
    const custom = this.handlers[operation];
    if (custom) return (await custom(options)) as never;
    if (!this.storageAttached) {
      throw new SidecarRequestError('Paused.', { code: 'storage_unavailable' });
    }
    return this.answer(operation, options) as never;
  }

  private find(nodeId: string | undefined): SidecarNode {
    const found = this.nodes.find((candidate) => candidate.nodeId === nodeId);
    if (!found) throw new SidecarRequestError('Unknown node.', { code: 'not_found' });
    return found;
  }

  private healthOf(nodeId: string) {
    return this.health.get(nodeId) ?? health(nodeId);
  }

  private snapshot(nodeId: string) {
    return {
      fabricId: this.fabricId,
      nodeId,
      health: this.healthOf(nodeId),
      attributes: this.attributes.get(nodeId) ?? [],
      truncated: false,
      takenAt: new Date().toISOString(),
    };
  }

  private answer(operation: string, { params, body }: Options): unknown {
    const nodeId = params?.nodeId;
    switch (operation) {
      case 'fabric.get':
        return {
          state: this.fabricId ? 'initialized' : 'uninitialized',
          fabricId: this.fabricId,
          rootCertFingerprint: this.fabricId ? 'a'.repeat(64) : null,
        };
      case 'fabric.create':
        this.fabricId = FABRIC_ID;
        return this.answer('fabric.get', {});
      case 'inventory.list':
        return { fabricId: this.fabricId, nodes: this.nodes };
      case 'inventory.get':
        return this.find(nodeId);
      case 'subscriptions.list':
        return { managed: true, fabricId: this.fabricId, nodes: this.nodes.map((n) => this.healthOf(n.nodeId)) };
      case 'nodes.state.get':
        return this.snapshot(this.find(nodeId).nodeId);
      case 'nodes.state.list':
        return { fabricId: this.fabricId, nodes: this.nodes.map((n) => this.snapshot(n.nodeId)) };
      case 'nodes.label.write': {
        const target = this.find(nodeId);
        if ((body?.endpointId ?? 0) === 0) target.nodeLabel = (body?.label as string) || null;
        return { nodeId, endpointId: body?.endpointId, label: body?.label };
      }
      case 'nodes.remove':
        this.find(nodeId);
        this.nodes = this.nodes.filter((candidate) => candidate.nodeId !== nodeId);
        return { nodeId, result: body?.force ? 'forgotten' : 'removed_from_fabric' };
      default:
        throw new SidecarRequestError(`Not scripted: ${operation}`, { code: 'unsupported_capability' });
    }
  }
}

export type AuditRecord = PluginAuditEvent & { details: Record<string, string | number | boolean> };

/** A stand-in for the host's audit log: stores what is recorded and answers the plugin's queries. */
export function fakeAudit() {
  const entries: (AuditRecord & { id: number; at: Date })[] = [];
  return {
    entries,
    record: jest.fn(async (event: PluginAuditEvent) => {
      entries.push({ ...(event as AuditRecord), id: entries.length + 1, at: new Date() });
      return { status: 'recorded' as const };
    }),
    query: jest.fn(async (query: PluginAuditQuery) => {
      const matching = entries
        .filter(
          (entry) =>
            (query.action === undefined || entry.action === query.action) &&
            (query.subject === undefined ||
              (entry.subject.type === query.subject.type && entry.subject.id === query.subject.id)) &&
            (query.cursor === undefined || entry.id < Number(query.cursor)),
        )
        .reverse();
      const items = matching.slice(0, query.limit ?? 50).map((entry): PluginAuditEntry => ({
        id: String(entry.id),
        at: entry.at,
        domain: 'matter',
        action: entry.action,
        operationId: entry.operationId,
        outcome: entry.outcome,
        actor: { kind: 'system' },
        subject: entry.subject,
        details: entry.details,
      }));
      const more = matching.length > items.length;
      return { status: 'ok' as const, items, nextCursor: more ? items[items.length - 1].id : null };
    }),
  };
}

/** The flows of the host: the saved trigger nodes of enabled flows, and what the plugin started. */
export function fakeFlows() {
  const nodes = new Map<string, { type: string; config: Record<string, unknown> }>();
  const started: { id: string; payload: { matter: Record<string, unknown> } }[] = [];
  return {
    nodes,
    started,
    /** What a started flow does; the trigger call resolves only once it is done, like the host's. */
    run: async (): Promise<void> => undefined,
    async trigger(
      type: string,
      matches: (config: Record<string, unknown>, id: string) => boolean,
      payload: object,
    ): Promise<void> {
      for (const [id, node] of [...nodes]) {
        if (node.type !== type || !matches(node.config, id)) continue;
        started.push({ id, payload: payload as { matter: Record<string, unknown> } });
        await this.run();
      }
    },
  };
}

/** What the battery notifier sends, and who may receive it. */
export function fakeNotifications() {
  const sent: PluginNotificationRequest[] = [];
  return {
    sent,
    dispatch: jest.fn(async (request: PluginNotificationRequest) => {
      sent.push(request);
    }),
    recipients: jest.fn(async (_keys: string[]) => [1, 2]),
    locales: jest.fn(async (ids: number[]) => new Map(ids.map((id) => [id, id === 2 ? 'de' : 'en']))),
  };
}

export function fakeContext(
  storage = createInMemoryPluginStorage(MATTER_STORAGE),
  audit = fakeAudit(),
  notifications = fakeNotifications(),
  flows = fakeFlows(),
) {
  const context = {
    hostVersion: '2.0.0',
    manifest: { id: 'matter', name: 'matter', version: '0.5.4-alpha.0', pluginDirectory: 'matter' },
    logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn(), log: jest.fn() },
    storage: storage.storage,
    persistence: storage.persistence,
    audit,
    // A reversible stand-in for the host's encryption, visibly not plaintext.
    notifications: { dispatch: notifications.dispatch },
    flows,
    hostData: { users: { listIdsWithAnyPermission: notifications.recipients, getLocales: notifications.locales } },
    secrets: {
      encrypt: (text: string) => `enc:${Buffer.from(text).toString('base64')}`,
      decrypt: (text: string) => Buffer.from(text.slice(4), 'base64').toString(),
    },
  } as unknown as PluginContext;
  return { context, audit, storage, notifications, flows };
}

export const FAST_TIMING: CommissioningTiming = {
  pollMs: 20,
  maxMs: 60_000,
  maxUnreachablePolls: 3,
  retainMs: 3_600_000,
};

/**
 * The services of one plugin run. Pass the same `fake` and `shared` context to start another run on the same storage and
 * sidecar, as after a restart of the API.
 */
export function createMatterHarness(
  options: {
    fake?: FakeMatter;
    shared?: ReturnType<typeof fakeContext>;
    timing?: Partial<CommissioningTiming>;
    /** The plugin BLE transport (a `createFakeBleHost` context); none by default, like a host without it. */
    ble?: PluginBleContext;
    /** Replaces the sidecar BLE channel of a Bluetooth session (default: a WebSocket to the sidecar). */
    bleChannels?: BleChannelFactory;
  } = {},
) {
  const fake = options.fake ?? new FakeMatter();
  const shared = options.shared ?? fakeContext();
  const { context, audit } = shared;
  const connectionService = { connection: fake } as unknown as MatterConnectionService;
  let storageStatus: StorageStatus = { state: 'attached', since: new Date().toISOString() };
  const storageListeners = new Set<(status: StorageStatus) => void>();
  const storage = {
    status: () => storageStatus,
    onStatusChange: (listener: (status: StorageStatus) => void) => {
      storageListeners.add(listener);
      return () => storageListeners.delete(listener);
    },
  } as unknown as MatterStorageService;
  const setStorage = (state: StorageStatus['state']) => {
    storageStatus = { state, since: new Date().toISOString() };
    for (const listener of storageListeners) listener(storageStatus);
  };
  // The storage follows the connection.
  fake.onStateChange(({ state }) => setStorage(state === 'connected' ? 'attached' : 'detached'));
  const bus = new MatterChangeBus();
  const reads = new MatterDeviceReadService(connectionService);
  const history = new MatterHistoryService(context);
  const auditService = new DeviceAuditService(context, bus, reads, history);
  const registry = new MatterCommandRegistry();
  const observed = new MatterObservedValues();
  const state = new MatterEndpointStateService(connectionService, reads, registry, observed);
  const commandAudit = new MatterCommandAuditService(auditService);
  const commands = new MatterCommandService(context, connectionService, reads, state, registry, commandAudit, bus);
  const endpointReads = new MatterEndpointReadService(connectionService, reads, state, commands);
  const events = new MatterDeviceEventService(context, connectionService, bus, auditService, registry, reads);
  const recovery = new MatterRecoveryService(context, connectionService, events);
  const batterySettings = new MatterBatterySettingsService(context);
  const battery = new MatterBatteryNotifier(context, reads, state, observed, batterySettings);
  const overview = new MatterDeviceOverviewService(context, reads, state);
  const ingestion = new MatterIngestionService(
    context,
    connectionService,
    storage,
    events,
    recovery,
    commands,
    observed,
    bus,
    battery,
  );
  const labels = new MatterLabelService(connectionService, reads, auditService, bus);
  const gate = new MatterOperationGate();
  const fabric = new MatterFabricService(connectionService, storage, gate, auditService, bus);
  const ble = new MatterBleService(
    options.ble ? ({ ...context, ble: options.ble } as PluginContext) : context,
    connectionService,
    options.bleChannels,
  );
  const commissioning = new MatterCommissioningService(
    context,
    connectionService,
    auditService,
    bus,
    gate,
    reads,
    labels,
    ble,
    { ...FAST_TIMING, ...options.timing },
  );
  const removal = new MatterNodeRemovalService(connectionService, reads, auditService, bus, gate, events);
  const sharing = new MatterNodeSharingService(connectionService, reads, auditService, gate);
  const watch = new MatterDeviceWatchService(context, connectionService, reads, state, observed, bus, storage);
  const triggers = new MatterFlowTriggerService(context, watch, bus);
  const schemas = new MatterStateSchemaService(reads, state);
  const stateReads = new MatterStateReadService(connectionService, reads, state);
  const waits = new MatterStateWaitService(watch);
  commands.onModuleInit();
  commissioning.onModuleInit();
  ingestion.onModuleInit();
  watch.onModuleInit();

  return {
    context,
    shared,
    fake,
    tables: matterStorage(context).tables,
    audit,
    entries: () => audit.entries,
    actions: () => audit.entries.map((entry) => entry.action),
    last: (action: string) => [...audit.entries].reverse().find((entry) => entry.action === action),
    bus,
    reads,
    state,
    registry,
    observed,
    battery,
    batterySettings,
    flows: shared.flows,
    watch,
    triggers,
    schemas,
    stateReads,
    waits,
    overview,
    notifications: shared.notifications,
    commands,
    endpointReads,
    events,
    recovery,
    ingestion,
    history,
    labels,
    gate,
    fabric,
    commissioning,
    ble,
    removal,
    sharing,
    storageAttached: () => setStorage('attached'),
    setStorage,
    async close() {
      waits.onModuleDestroy();
      triggers.onModuleDestroy();
      watch.onModuleDestroy();
      ingestion.onModuleDestroy();
      await commands.onModuleDestroy();
      await commissioning.onModuleDestroy();
      await ble.onModuleDestroy();
      sharing.onModuleDestroy();
    },
  };
}
export type MatterHarness = ReturnType<typeof createMatterHarness>;

export async function waitFor(condition: () => boolean | Promise<boolean>, ms = 3_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
