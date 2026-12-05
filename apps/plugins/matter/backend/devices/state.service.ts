import type { CommandOutcomePayload, DeviceStatePayload, NodeHealth } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MatterCommandAuditService } from '../commands/audit.service';
import { applySidecarOutcome, observeReport, settleCommand, type CommandNotice } from '../commands/ledger';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage, type MatterTables } from '../plugin-storage/access';
import { MatterChangeBus, type MatterExternalChange } from './change-bus';
import { pruneCommands } from './commands';
import type { MatterCommand, MatterEndpoint, MatterNodeHealth } from './entities';
import { stateKeyFor } from './profile';
import type { CapabilityState, CounterEvent } from '../../shared/profiles';
import { capabilityStates } from '../profiles/capabilities';
import { capabilityContextOf, matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { CUMULATIVE_ENERGY_STATE_KEYS, detectCounterEvent } from '../profiles/normalize';
import {
  applyReport,
  applyRequest,
  canonicalJson,
  emptyState,
  toView,
  type NodeLiveness,
  type StateEntryView,
} from './state-machine';
import { silenceWindowMs } from './health';
import { parseIcd } from './history-entries';

export type IngestStats = {
  applied: number;
  /** Older than the stored observation, or a duplicate. */
  outOfOrder: number;
  unknownEndpoint: number;
  inactiveNode: number;
  unmappedCluster: number;
  unknownCommand: number;
  /** Observed further in the future than clock skew explains; applying it would freeze the row. */
  futureTimestamp: number;
  /** A value larger than `MAX_VALUE_BYTES` once serialized. */
  oversizedValue: number;
  /** Dropped because the ingestion queue was full. */
  dropped: number;
};

export type RecordRequestInput = {
  endpointRef: string;
  stateKey: string;
  clusterId: number;
  commandId: number;
  value: unknown;
  requestedBy: number | null;
  /** The idempotency key. Recording the same request twice changes nothing. */
  requestId: string;
  correlationId?: string | null;
  /** A second state key the command changes, such as On/Off when a dimmer gets a level. */
  implied?: { stateKey: string; value: unknown };
  profileKey?: string;
  profileCommandId?: string;
  args?: Record<string, unknown>;
  origin?: 'direct' | 'flow';
  confirmed?: boolean;
};

/**
 * One event for the state, already validated against the contract. `receivedAt` is when the plugin received it.
 * `reconciled` marks a value from a reconciliation snapshot: nobody watched it change.
 */
export type StateEvent = (
  | { type: 'device.state'; payload: DeviceStatePayload; reconciled?: boolean }
  | { type: 'command.outcome'; payload: CommandOutcomePayload }
) & { receivedAt?: string };

/** How far a device or sidecar clock may run ahead of the plugin's before a report is rejected. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;
/** The largest stored value, serialized. Matter attribute values are small; a larger one is a fault upstream. */
export const MAX_VALUE_BYTES = 4_096;

type Resolved = { endpoint: MatterEndpoint } | { ignored: 'unknownEndpoint' | 'inactiveNode' };
type Counters = Omit<IngestStats, 'dropped'>;
/**
 * The counters an event can raise, and the endpoints whose state it wrote. They are merged into `stats` and announced
 * only once the event's transaction committed.
 */
type Delta = Counters & { touched: Set<string>; external: MatterExternalChange[]; notices: CommandNotice[] };
const newDelta = (): Delta => ({
  touched: new Set(),
  external: [],
  notices: [],
  applied: 0,
  outOfOrder: 0,
  unknownEndpoint: 0,
  inactiveNode: 0,
  unmappedCluster: 0,
  unknownCommand: 0,
  futureTimestamp: 0,
  oversizedValue: 0,
});
/** The active fabrics events may reach, by the fabric ID an event names (`''` when it names none). */
type FabricLookup = Map<string, Promise<string[]>>;

/**
 * The current state of endpoints: reported, requested, accepted, external change and faults, one row per state key
 * updated in place. Telemetry only ever updates that row: it writes no history and no audit entries; only the outcome
 * of a command does. The commands table is a bounded log of requests. Every write runs in a host transaction.
 */
@Injectable()
export class MatterStateService {
  readonly stats: IngestStats = {
    applied: 0,
    outOfOrder: 0,
    unknownEndpoint: 0,
    inactiveNode: 0,
    unmappedCluster: 0,
    unknownCommand: 0,
    futureTimestamp: 0,
    oversizedValue: 0,
    dropped: 0,
  };

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterChangeBus) private readonly changes: MatterChangeBus,
    @Optional() @Inject(MatterCommandAuditService) private readonly commandAudit?: MatterCommandAuditService,
  ) {}

  private get storage() {
    return matterStorage(this.context);
  }

  // --- reads ---------------------------------------------------------------------------------------------------

  async read(endpointRef: string, now: number = Date.now()): Promise<StateEntryView[]> {
    const rows = await this.stateRows(endpointRef);
    const liveness = rows.length === 0 ? null : await this.livenessOf(endpointRef);
    return rows.map((row) => toView(row, now, liveness));
  }

  /**
   * The state entries (unchanged, as `read` returns them) and the endpoint's normalized capabilities: every standard
   * profile it matches, with values, units, quality, freshness, constraints, command availability and provenance.
   */
  async readCapabilities(
    endpointOrRef: MatterEndpoint | string,
    now: number = Date.now(),
  ): Promise<{ states: StateEntryView[]; capabilities: CapabilityState[] }> {
    const { tables } = this.storage;
    const endpoint = typeof endpointOrRef === 'string' ? await tables.endpoints.get(endpointOrRef) : endpointOrRef;
    if (!endpoint) return { states: [], capabilities: [] };
    const [rows, node, health, clusters] = await Promise.all([
      this.stateRows(endpoint.id),
      tables.nodes.get(endpoint.nodeRef),
      tables.nodeHealth.get(endpoint.nodeRef) as Promise<MatterNodeHealth | null>,
      tables.endpointClusters.find({ where: { endpointRef: endpoint.id, removedAt: null } }),
    ]);
    const liveness = livenessFrom(health);
    const states = rows.map((row) => toView(row, now, liveness));
    const entries = states.map((view, index) => ({
      ...view,
      counterEvent: parseCounterEvent(rows[index].counterEvent),
    }));
    const capabilities = capabilityStates(
      matchProfiles(matchInputOf(endpoint, clusters)),
      entries,
      capabilityContextOf(node, health),
    );
    return { states, capabilities };
  }

  private stateRows(endpointRef: string) {
    return this.storage.tables.endpointState.find({
      where: { endpointRef },
      orderBy: [{ field: 'stateKey', direction: 'asc' }],
    });
  }

  private async livenessOf(endpointRef: string): Promise<NodeLiveness | null> {
    const endpoint = await this.storage.tables.endpoints.get(endpointRef);
    if (!endpoint) return null;
    return livenessFrom((await this.storage.tables.nodeHealth.get(endpoint.nodeRef)) as MatterNodeHealth | null);
  }

  // --- commands (backend/commands) ---------------------------------------------------------------------------------

  /** Records that a command was requested for a state key. Sets `requested`; the command stays unconfirmed. */
  async recordRequest(input: RecordRequestInput, now: string = new Date().toISOString()): Promise<StateEntryView> {
    await this.claimRequest(input, now);
    const row = await this.storage.tables.endpointState.findOne({
      where: { endpointRef: input.endpointRef, stateKey: input.stateKey },
    });
    return toView(row ?? emptyState(input.endpointRef, input.stateKey, randomUUID(), now));
  }

  /**
   * Inserts the command row with its Requested State, and says whether this call inserted it: only then may the caller
   * dispatch. `guard` runs in the same transaction before the insert; throwing from it records nothing.
   */
  async claimRequest(
    input: RecordRequestInput,
    now: string = new Date().toISOString(),
    guard?: (tables: MatterTables) => Promise<void>,
  ): Promise<boolean> {
    const inserted = await this.storage.transaction(async (tables) => {
      // Recorded before: nothing changes, whatever happened to the state row since.
      if (await tables.commands.get(input.requestId)) return false;
      await guard?.(tables);
      await this.requestState(tables, input, input.stateKey, input.value, now);
      if (input.implied) {
        await this.requestState(tables, input, input.implied.stateKey, input.implied.value, now);
      }
      await tables.commands.insert(commandRow(input, now));
      await pruneCommands(tables, new Date(now));
      return true;
    });
    if (inserted) this.changes.stateChanged([input.endpointRef]);
    return inserted;
  }

  private async requestState(
    tables: MatterTables,
    input: RecordRequestInput,
    stateKey: string,
    value: unknown,
    now: string,
  ): Promise<void> {
    const current = await tables.endpointState.findOne({ where: { endpointRef: input.endpointRef, stateKey } });
    const next = applyRequest(current ?? emptyState(input.endpointRef, stateKey, randomUUID(), now), {
      value,
      requestedAt: now,
      requestedBy: input.requestedBy,
      requestId: input.requestId,
      correlationId: input.correlationId ?? null,
    });
    await tables.endpointState.upsert(next, { conflictOn: ['id'] });
  }

  /**
   * Runs one step of a stored command's state machine (`backend/commands/ledger`) in a transaction, then announces the
   * change and audits what it settled. Nothing happens for a command that is not stored.
   */
  async updateCommand(
    requestId: string,
    work: (tables: MatterTables, command: MatterCommand, notices: CommandNotice[]) => Promise<unknown>,
  ): Promise<void> {
    const delta = newDelta();
    await this.storage.transaction(async (tables) => {
      const command = await tables.commands.get(requestId);
      if (!command) return;
      await work(tables, command, delta.notices);
      if (await commandChanged(tables, command)) delta.touched.add(command.endpointRef);
    });
    await this.merge(delta);
  }

  /** A physical command timed out: the effect is unknown. It becomes `uncertain` and is never retried here. */
  recordTimeout(requestId: string, now: string = new Date().toISOString()): Promise<void> {
    return this.updateCommand(requestId, (tables, command, notices) =>
      settleCommand(tables, command, { result: 'uncertain', reason: 'timeout' }, now, notices),
    );
  }

  // --- event ingestion -------------------------------------------------------------------------------------------

  /**
   * Applies events in order, in one transaction: one commit for a whole burst of telemetry. The record port has no
   * savepoints, so an event that cannot be applied cannot be undone alone inside that transaction: the whole batch
   * is rolled back and its events are applied one by one, each in a transaction of its own. The rare failing event is
   * then skipped alone, and the others still apply.
   */
  async ingest(events: readonly StateEvent[], receivedAt: string = new Date().toISOString()): Promise<void> {
    if (events.length === 0) return;
    const batch = newDelta();
    // `merge` (counters and live signals) runs only after the try: a throwing listener must never make a committed
    // batch look failed and be applied a second time, one event at a time.
    let committed = false;
    try {
      const fabrics: FabricLookup = new Map();
      await this.storage.transaction(async (tables) => {
        for (const event of events)
          await this.applyEvent(tables, fabrics, event, event.receivedAt ?? receivedAt, batch);
      });
      committed = true;
    } catch {
      this.context.logger.debug?.('A batch of Matter events is applied one by one after one of them failed.');
    }
    if (committed) return this.merge(batch);
    for (const event of events) {
      const delta = newDelta();
      let applied = false;
      try {
        await this.storage.transaction((tables) =>
          this.applyEvent(tables, new Map(), event, event.receivedAt ?? receivedAt, delta),
        );
        applied = true;
      } catch {
        this.context.logger.warn?.('A Matter event could not be applied to the device state.');
      }
      if (applied) await this.merge(delta);
    }
  }

  private applyEvent(
    tables: MatterTables,
    fabrics: FabricLookup,
    event: StateEvent,
    at: string,
    delta: Delta,
  ): Promise<void> {
    return event.type === 'device.state'
      ? this.reportIn(tables, fabrics, event.payload, at, delta, event.reconciled === true)
      : this.outcomeIn(tables, fabrics, event.payload, at, delta);
  }

  private async merge(delta: Delta): Promise<void> {
    const { touched, external, notices, ...counters } = delta;
    for (const key of Object.keys(counters) as (keyof Counters)[]) this.stats[key] += counters[key];
    this.changes.stateChanged(touched);
    for (const change of external) this.changes.externalChange(change);
    await this.commandAudit?.announce(notices);
  }

  /** One `device.state` event on its own. */
  ingestReport(payload: DeviceStatePayload, receivedAt: string = new Date().toISOString()): Promise<void> {
    return this.ingest([{ type: 'device.state', payload }], receivedAt);
  }

  /** One `command.outcome` event on its own. */
  ingestOutcome(payload: CommandOutcomePayload, now: string = new Date().toISOString()): Promise<void> {
    return this.ingest([{ type: 'command.outcome', payload }], now);
  }

  private async reportIn(
    tables: MatterTables,
    fabrics: FabricLookup,
    payload: DeviceStatePayload,
    receivedAt: string,
    delta: Delta,
    reconciled = false,
  ): Promise<void> {
    const stateKey = stateKeyFor(payload.clusterId, payload.attributeId);
    if (stateKey === null) return void (delta.unmappedCluster += 1);
    if (Date.parse(payload.observedAt) > Date.parse(receivedAt) + MAX_CLOCK_SKEW_MS) {
      return void (delta.futureTimestamp += 1);
    }
    if (!fitsValueBound(payload.value)) return void (delta.oversizedValue += 1);
    const resolved = await this.resolve(tables, fabrics, payload);
    if ('ignored' in resolved) return void (delta[resolved.ignored] += 1);
    const row =
      (await tables.endpointState.findOne({ where: { endpointRef: resolved.endpoint.id, stateKey } })) ??
      emptyState(resolved.endpoint.id, stateKey, randomUUID(), receivedAt);
    const report = {
      value: payload.value,
      observedAt: payload.observedAt,
      source: payload.source,
      fault: payload.fault,
      maxIntervalSec: payload.maxIntervalSec,
      // A priming report delivers values nobody watched change, like a reconciliation snapshot.
      reconciled: reconciled || payload.priming === true,
    };
    const next = applyReport(row, report, receivedAt);
    if (!next) return void (delta.outOfOrder += 1);
    if (!payload.fault && CUMULATIVE_ENERGY_STATE_KEYS.has(stateKey)) {
      const event = detectCounterEvent(parseStored(row.reportedValue), payload.value, payload.observedAt);
      if (event) next.counterEvent = JSON.stringify(event);
    }
    await tables.endpointState.upsert(next, { conflictOn: ['id'] });
    delta.touched.add(resolved.endpoint.id);
    if (next.externalChangeAt !== null && next.externalChangeAt !== row.externalChangeAt) {
      delta.external.push({
        nodeRef: resolved.endpoint.nodeRef,
        endpointRef: resolved.endpoint.id,
        stateKey,
        value: payload.value,
        previousValue: parseStored(row.reportedValue),
        observedAt: next.externalChangeAt,
      });
    }
    // A matching report resolves the command, or is its late report.
    await observeReport(tables, row, next, report, receivedAt, delta.notices);
    delta.applied += 1;
  }

  private async outcomeIn(
    tables: MatterTables,
    fabrics: FabricLookup,
    payload: CommandOutcomePayload,
    now: string,
    delta: Delta,
  ): Promise<void> {
    const resolved = await this.resolve(tables, fabrics, payload);
    if ('ignored' in resolved) return void (delta[resolved.ignored] += 1);
    const command = await tables.commands.get(payload.requestId);
    // A command this plugin did not record (or that was pruned) cannot be attributed to any state. Neither can one
    // that the event places on another endpoint.
    if (!command || command.endpointRef !== resolved.endpoint.id) return void (delta.unknownCommand += 1);
    await applySidecarOutcome(tables, command, payload, now, delta.notices);
    delta.applied += 1;
    if (await commandChanged(tables, command)) delta.touched.add(command.endpointRef);
  }

  /**
   * Events only reach live endpoints of a claimed, unclaimed or detached node of the active fabric (or of the fabric
   * the event names, which must be the active one). The active fabrics are looked up once per batch, and the node and
   * endpoint by one query each.
   */
  private async resolve(
    tables: MatterTables,
    fabrics: FabricLookup,
    target: { fabricId?: string; nodeId: string; endpointId: number },
  ): Promise<Resolved> {
    const lookupKey = target.fabricId ?? '';
    let active = fabrics.get(lookupKey);
    if (!active) {
      active = tables.fabrics
        .find({
          where: {
            status: 'active',
            retiredAt: null,
            ...(target.fabricId === undefined ? {} : { fabricId: target.fabricId }),
          },
        })
        .then((rows) => rows.map((row) => row.id));
      fabrics.set(lookupKey, active);
    }
    const fabricRefs = await active;
    const found =
      fabricRefs.length === 0
        ? null
        : await tables.nodes.findOne({
            where: { nodeId: target.nodeId, fabricRef: { in: fabricRefs }, removedAt: null },
          });
    if (!found) return { ignored: 'unknownEndpoint' };
    if (found.lifecycleState === 'archived' || found.lifecycleState === 'removed') return { ignored: 'inactiveNode' };
    const endpoint = await tables.endpoints.findOne({
      where: { nodeRef: found.id, endpointId: target.endpointId, removedAt: null },
    });
    return endpoint ? { endpoint } : { ignored: 'unknownEndpoint' };
  }
}

/** Whether the stored command differs from `before`: its state rows only change with it. */
async function commandChanged(tables: MatterTables, before: MatterCommand): Promise<boolean> {
  return canonicalJson(await tables.commands.get(before.requestId)) !== canonicalJson(before);
}

/** A command row as it is before anything was sent. */
function commandRow(input: RecordRequestInput, now: string): MatterCommand {
  return {
    requestId: input.requestId,
    endpointRef: input.endpointRef,
    clusterId: input.clusterId,
    commandId: input.commandId,
    stateKey: input.stateKey,
    requestedAt: now,
    requestedBy: input.requestedBy,
    correlationId: input.correlationId ?? null,
    outcome: 'requested',
    acceptedAt: null,
    reportedAt: null,
    failureCode: null,
    profileKey: input.profileKey ?? null,
    profileCommandId: input.profileCommandId ?? null,
    args: input.args ? canonicalJson(input.args) : null,
    origin: input.origin ?? null,
    confirmed: input.confirmed ?? null,
    requestedValue: canonicalJson(input.value),
    reportedValue: null,
    rejectedAt: null,
    timedOutAt: null,
    uncertainActuation: null,
    result: null,
    reason: null,
    lateReportAt: null,
    lateReportValue: null,
  };
}

function fitsValueBound(value: unknown): boolean {
  try {
    return Buffer.byteLength(canonicalJson(value)) <= MAX_VALUE_BYTES;
  } catch {
    // Nested deeper than the stack allows.
    return false;
  }
}

function parseStored(json: string | null): unknown {
  if (json === null) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

/**
 * The node's subscription vouches for its unchanged values while it is alive (reachable or sleeping), and a node's
 * silence window is the least time its values stay current: a sleeping ICD's values do not go stale while it sleeps.
 */
function livenessFrom(health: MatterNodeHealth | null): NodeLiveness | null {
  if (!health || health.connectionState === null) return null;
  const alive = health.healthState === 'reachable' || health.healthState === 'sleeping';
  return {
    confirmedAt: alive && health.subscriptionActive ? health.lastContactAt : null,
    windowMs: silenceWindowMs({
      connectionState: health.connectionState as NodeHealth['connectionState'],
      subscriptionActive: health.subscriptionActive === true,
      maxIntervalSec: health.maxIntervalSec,
      intermittent: health.intermittent === true,
      icd: parseIcd(health.icd),
    }),
  };
}

function parseCounterEvent(json: string | null): CounterEvent | null {
  const parsed = parseStored(json) as Partial<CounterEvent> | null;
  if (!parsed || (parsed.kind !== 'reset' && parsed.kind !== 'wrap') || typeof parsed.at !== 'string') return null;
  const previousValue = typeof parsed.previousValue === 'number' ? parsed.previousValue : null;
  return { kind: parsed.kind, previousValue, at: parsed.at };
}
