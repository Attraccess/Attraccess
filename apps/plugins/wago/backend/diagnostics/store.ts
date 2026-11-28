import { BOUNDED_MESSAGES_CAPABILITY, DROP_REASONS, type DropReason } from '../../shared/capabilities';
import { CONTROLLER_CLOCK_TOLERANCE_MS } from '../../shared/clock';
import { parseControllerJson } from '../protocol/index';
import type { DiagnosticStream } from './envelope';
import { parseLastWill, STALE_AFTER_MS } from '../controllers/presence';
import { LAST_WILL_TOPIC } from '../../shared/capabilities';
import {
  admitEnvelope,
  CANONICAL_UNITS,
  canonicalEnvelope,
  DIAGNOSTIC_CATEGORIES,
  emptyStream,
  sourceTime,
  validEnvelope,
} from './envelope';
import { safeValidationSummaries } from './validation';

export interface DiagnosticAcknowledgement {
  id: string;
  status: 'accepted' | 'duplicate' | 'rejected' | 'dispatch-failed' | 'timeout';
  receivedAt: string;
}

export interface DiagnosticSample {
  kind: 'input' | 'output' | 'measurement';
  value: boolean | number;
  unit?: string;
  measurementKind?: 'live' | 'cumulative';
  sourceAt: string | null;
  streamId: string | null;
  sequence: number | null;
  receivedAt: string;
}

export interface RuntimeDiagnostics extends DiagnosticStream {
  touched: number;
  heartbeatAt?: string;
  /** Messages the controller dropped by reason; only from runtimes that advertise bounded messages. */
  dropCounts?: Record<DropReason, number>;
  legacyHeartbeatSequence?: number;
  /** The newest MQTT connection heard from the active stream, and the one the last will reported as gone. */
  connection?: number;
  lostConnection?: number;
  connected?: boolean;
  hardwareAvailable?: boolean;
  revision?: number;
  contentHash?: string;
  stateSourceAt?: string;
  manualOutputChannelIds?: string[];
  measurementAfter?: number;
  inputs: Record<string, DiagnosticSample>;
  outputs: Record<string, DiagnosticSample>;
  measurements: Record<string, DiagnosticSample>;
  cumulativeMeasurements: Record<string, DiagnosticSample>;
  rejection?: {
    revision: number;
    contentHash: string;
    receivedAt: string;
    errors: Array<{ path: string; code: string }>;
  };
  faults: Record<string, { code: string; receivedAt: string; sourceAt: string | null }>;
  acknowledgements: Record<string, DiagnosticAcknowledgement>;
  events: Array<{ kind: string; receivedAt: string }>;
}

/** Drop counters are read only from a runtime that advertises the capability, and only known reasons. */
export function heartbeatDropCounts(data: Record<string, unknown>): Record<DropReason, number> | undefined {
  const counts = data.dropCounts;
  if (
    !Array.isArray(data.capabilities) ||
    !data.capabilities.includes(BOUNDED_MESSAGES_CAPABILITY) ||
    !counts ||
    typeof counts !== 'object' ||
    Array.isArray(counts)
  )
    return undefined;
  const result = {} as Record<DropReason, number>;
  for (const reason of DROP_REASONS) {
    const value = (counts as Record<string, unknown>)[reason];
    if (!Number.isSafeInteger(value) || (value as number) < 0) return undefined;
    result[reason] = value as number;
  }
  return result;
}

export type SampleMetadata = Pick<DiagnosticSample, 'sourceAt' | 'receivedAt' | 'streamId' | 'sequence'>;

export const faultCodes = new Set([
  'measurement_read_failed',
  'device_write_failed',
  'feedback_mismatch',
  'feedback_read_failed',
  'modbus_read_failed',
  'modbus_rtu_quarantined',
  'digital_read_failed',
]);

export const MAX_CHANNELS = 256;

export const MAX_CONTROLLERS = 256;

export const RETENTION_MS = 15 * 60_000;

export function identifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 256 &&
    !Array.from(value).some((character) => character.charCodeAt(0) < 32)
  );
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function validEventPayload(data: Record<string, unknown>, kind: string, canonical: boolean): boolean {
  if (
    canonical &&
    kind === 'configuration/reported' &&
    (!Number.isSafeInteger(data.revision) ||
      (data.revision as number) < 1 ||
      typeof data.contentHash !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(data.contentHash) ||
      !Array.isArray(data.errors))
  )
    return false;
  if (
    kind === 'measurements' &&
    (!identifier(data.channelId) ||
      typeof data.value !== 'number' ||
      !Number.isFinite(data.value) ||
      (canonical
        ? !Number.isSafeInteger(data.value) ||
          !CANONICAL_UNITS.includes(data.unit as string) ||
          !['live', 'cumulative'].includes(data.kind as string)
        : !['ampere', 'volt', 'watt', 'percent'].includes(data.unit as string)))
  )
    return false;
  if (kind === 'faults' && !identifier(data.channelId)) return false;
  if (
    kind === 'acknowledgements' &&
    (!identifier(data.id) || !['accepted', 'duplicate', 'rejected'].includes(data.status as string))
  )
    return false;
  return true;
}

export function validStatePayload(data: Record<string, unknown>, kind: string, canonical: boolean): boolean {
  if (kind !== 'state') return true;
  if (
    data.manualOutputChannelIds !== undefined &&
    (!Array.isArray(data.manualOutputChannelIds) ||
      data.manualOutputChannelIds.length > MAX_CHANNELS ||
      !data.manualOutputChannelIds.every(identifier))
  )
    return false;
  return !canonical || validCanonicalState(data);
}

function validCanonicalState(data: Record<string, unknown>): boolean {
  if (
    data.readiness !== undefined &&
    (!isObject(data.readiness) ||
      (data.readiness.hardwareAvailable !== undefined && typeof data.readiness.hardwareAvailable !== 'boolean'))
  )
    return false;
  if (!(
    data.contentHash === null ||
    (typeof data.contentHash === 'string' && /^[0-9a-f]{64}$/i.test(data.contentHash))
  ))
    return false;
  return (
    typeof data.connected === 'boolean' &&
    (data.revision === null || (Number.isSafeInteger(data.revision) && (data.revision as number) >= 0)) &&
    isObject(data.outputs) &&
    (data.inputs === undefined || isObject(data.inputs)) &&
    [...Object.values(data.outputs), ...Object.values(isObject(data.inputs) ? data.inputs : {})].every(
      (value) => typeof value === 'boolean',
    )
  );
}

export function freshness(
  timestamp: string | null | undefined,
  now = Date.now(),
  maxAge = STALE_AFTER_MS,
): Freshness {
  if (!timestamp) return 'missing';
  const time = sourceTime(timestamp);
  if (time === null) return 'invalid';
  if (time > now + CONTROLLER_CLOCK_TOLERANCE_MS) return 'future';
  return now - time > maxAge ? 'stale' : 'fresh';
}

export type Freshness = 'missing' | 'invalid' | 'future' | 'stale' | 'fresh';

export class WagoDiagnosticsStore {
  public constructor(protected readonly now: () => number = Date.now) {}

  protected readonly controllers = new Map<number, RuntimeDiagnostics>();

  protected readonly commands = new Map<string, { controllerId: number; channelId: string; at: number }>();

  protected applyEvents(
    id: number,
    state: RuntimeDiagnostics,
    kind: string,
    data: Record<string, unknown>,
    canonical: boolean,
    metadata: SampleMetadata,
  ): void {
    const { receivedAt } = metadata;
    if (
      kind === 'measurements' &&
      identifier(data.channelId) &&
      typeof data.value === 'number' &&
      Number.isFinite(data.value) &&
      (canonical ? CANONICAL_UNITS : ['ampere', 'volt', 'watt', 'percent']).includes(data.unit as string)
    ) {
      const collection = canonical && data.kind === 'cumulative' ? state.cumulativeMeasurements : state.measurements;
      collection[data.channelId] = {
        kind: 'measurement',
        value: data.value,
        unit: data.unit as string,
        ...(canonical ? { measurementKind: data.kind as 'live' | 'cumulative' } : {}),
        ...metadata,
      };
      const fault = state.faults[data.channelId];
      if (
        canonical &&
        fault?.sourceAt &&
        ['measurement_read_failed', 'modbus_read_failed', 'modbus_rtu_quarantined'].includes(fault.code) &&
        (sourceTime(metadata.sourceAt) as number) > (sourceTime(fault.sourceAt) as number)
      )
        delete state.faults[data.channelId];
    }
    if (kind === 'faults' && identifier(data.channelId))
      state.faults[data.channelId] = {
        code: faultCodes.has(data.code as string) ? (data.code as string) : 'runtime_fault',
        receivedAt,
        sourceAt: metadata.sourceAt,
      };
    if (
      kind === 'acknowledgements' &&
      identifier(data.id) &&
      ['accepted', 'duplicate', 'rejected'].includes(data.status as string)
    ) {
      const command = this.commands.get(data.id);
      if (command?.controllerId === id) {
        state.acknowledgements[command.channelId] = {
          id: data.id,
          status: data.status as DiagnosticAcknowledgement['status'],
          receivedAt,
        };
        this.commands.delete(data.id);
      }
    }
    if (
      kind === 'configuration/reported' &&
      Number.isSafeInteger(data.revision) &&
      typeof data.contentHash === 'string'
    )
      state.rejection = {
        revision: data.revision as number,
        contentHash: data.contentHash,
        receivedAt,
        errors: safeValidationSummaries(data.errors),
      };
  }

  protected applyState(
    state: RuntimeDiagnostics,
    data: Record<string, unknown>,
    canonical: boolean,
    metadata: SampleMetadata,
  ): void {
    const contentHash =
      typeof data.contentHash === 'string' && /^[0-9a-f]{64}$/i.test(data.contentHash) ? data.contentHash : undefined;
    const hardwareAvailable =
      isObject(data.readiness) && typeof data.readiness.hardwareAvailable === 'boolean'
        ? data.readiness.hardwareAvailable
        : undefined;
    if (
      state.connected !== data.connected ||
      state.revision !== data.revision ||
      state.contentHash !== contentHash ||
      state.hardwareAvailable !== hardwareAvailable
    ) {
      if (state.stateSourceAt || (canonical && state.connected === false))
        state.measurementAfter = canonical ? (sourceTime(data.timestamp) as number) : this.now();
      state.measurements = Object.create(null);
      state.cumulativeMeasurements = Object.create(null);
    }
    state.inputs = Object.create(null);
    state.outputs = Object.create(null);
    if (typeof data.connected === 'boolean') state.connected = data.connected;
    state.revision = Number.isSafeInteger(data.revision) ? (data.revision as number) : undefined;
    state.contentHash = contentHash;
    state.hardwareAvailable = hardwareAvailable;
    state.stateSourceAt = canonical ? (data.timestamp as string) : undefined;
    state.manualOutputChannelIds =
      canonical && Array.isArray(data.manualOutputChannelIds) ? (data.manualOutputChannelIds as string[]) : undefined;
    if (data.outputs && typeof data.outputs === 'object' && !Array.isArray(data.outputs)) {
      for (const [channelId, value] of Object.entries(data.outputs).slice(0, MAX_CHANNELS)) {
        if (identifier(channelId) && typeof value === 'boolean')
          state.outputs[channelId] = { kind: 'output', value, ...metadata };
      }
    }
    if (isObject(data.inputs))
      for (const [channelId, value] of Object.entries(data.inputs).slice(0, MAX_CHANNELS)) {
        if (identifier(channelId) && typeof value === 'boolean')
          state.inputs[channelId] = { kind: 'input', value, ...metadata };
      }
    for (const id of [...Object.keys(state.outputs), ...Object.keys(state.inputs)]) {
      if (['modbus_read_failed', 'digital_read_failed'].includes(state.faults[id]?.code)) delete state.faults[id];
    }
  }

  protected admitIncoming(
    id: number,
    state: RuntimeDiagnostics,
    kind: string,
    data: Record<string, unknown>,
    canonical: boolean,
  ): boolean {
    if (!canonical && kind === 'heartbeat' && typeof data.sequence === 'number') {
      if (data.sequence < (state.legacyHeartbeatSequence ?? 0)) return false;
      state.legacyHeartbeatSequence = data.sequence;
    }
    if (canonical) {
      if (
        kind === 'measurements' &&
        state.measurementAfter !== undefined &&
        (sourceTime(data.timestamp) as number) <= state.measurementAfter
      )
        return false;
      const previousStream = state.activeStream;
      const admission = admitEnvelope(state, data, kind, this.now());
      if (admission === 'rejected') {
        if (state.trackingExhausted) {
          state.connected = false;
          this.controllers.set(id, state);
        }
        return false;
      }
      if (admission === 'restart') {
        // Measurements carry no configuration revision: they must postdate the accepted mapping/connection epoch.
        state.measurementAfter = (sourceTime(data.timestamp) as number) - (previousStream ? 0 : 1);
        state.inputs = Object.create(null);
        state.outputs = Object.create(null);
        state.measurements = Object.create(null);
        state.cumulativeMeasurements = Object.create(null);
        state.connected = undefined;
        state.heartbeatAt = undefined;
        state.rejection = undefined;
        state.hardwareAvailable = undefined;
        state.stateSourceAt = undefined;
        state.manualOutputChannelIds = undefined;
        state.revision = undefined;
        state.contentHash = undefined;
        state.connection = undefined;
        state.lostConnection = undefined;
      }
      if (Number.isSafeInteger(data.connection))
        state.connection = Math.max(state.connection ?? 0, data.connection as number);
    } else if (state.activeStream && !['heartbeat', 'configuration/reported'].includes(kind)) {
      if (kind === 'state' && data.connected === false) {
        state.connected = false;
        state.measurementAfter = this.now();
        state.stateSourceAt = undefined;
        this.controllers.set(id, state);
      }
      return false;
    }
    return true;
  }

  /** Marks the active stream's connection as gone; a will of an earlier stream or connection changes nothing. */
  private ingestLastWill(id: number, payload: Buffer): boolean {
    const will = parseLastWill(payload);
    const state = this.controllers.get(id);
    if (!will || !state || state.activeStream !== will.streamId || (state.connection ?? 0) > will.connection)
      return false;
    state.lostConnection = will.connection;
    state.touched = this.now();
    return true;
  }

  /** True while the last will of the controller's newest connection is the latest news from it. */
  connectionLost(id: number): boolean {
    this.prune();
    const state = this.controllers.get(id);
    return state?.lostConnection !== undefined && (state.connection ?? 0) <= state.lostConnection;
  }

  ingest(id: number, kind: string, payload: Buffer): boolean {
    this.prune();
    if (kind === LAST_WILL_TOPIC) return this.ingestLastWill(id, payload);
    let data: Record<string, unknown>;
    try {
      data = parseControllerJson(payload, 'diagnostic message') as Record<string, unknown>;
    } catch {
      return false;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    if (!DIAGNOSTIC_CATEGORIES.includes(kind)) return false;
    const canonical = canonicalEnvelope(data, kind);
    if (canonical && !validEnvelope(data, this.now())) return false;
    if (!validStatePayload(data, kind, canonical) || !validEventPayload(data, kind, canonical)) return false;
    // Never evict active stream tombstones to admit another controller within their retention window.
    const oldest = [...this.controllers].find(([, value]) => !value.activeStream)?.[0];
    if (!this.controllers.has(id) && this.controllers.size >= MAX_CONTROLLERS && oldest === undefined) return false;
    if (!this.controllers.has(id) && this.controllers.size >= MAX_CONTROLLERS && oldest !== undefined)
      this.controllers.delete(oldest);
    const state = this.working(id);
    if (!this.admitIncoming(id, state, kind, data, canonical)) return false;
    state.touched = this.now();
    const receivedAt = new Date(this.now()).toISOString();
    const metadata = {
      sourceAt: canonical ? (data.timestamp as string) : null,
      receivedAt,
      streamId: canonical ? (state.activeStream as string) : null,
      sequence: canonical ? (data.sequence as number) : null,
    };
    if (kind === 'heartbeat') {
      state.heartbeatAt = canonical ? (data.timestamp as string) : receivedAt;
      state.dropCounts = heartbeatDropCounts(data);
    }
    if (kind === 'state') this.applyState(state, data, canonical, metadata);
    this.applyEvents(id, state, kind, data, canonical, metadata);
    for (const collection of [
      state.cumulativeMeasurements,
      state.inputs,
      state.outputs,
      state.measurements,
      state.faults,
      state.acknowledgements,
    ]) {
      while (Object.keys(collection).length > MAX_CHANNELS) delete collection[Object.keys(collection)[0]];
    }
    state.events.push({ kind, receivedAt });
    state.events = state.events.slice(-50);
    this.controllers.set(id, state);
    return true;
  }

  canTrack(id: number): boolean {
    this.prune();
    return (
      this.controllers.has(id) ||
      this.controllers.size < MAX_CONTROLLERS ||
      [...this.controllers.values()].some((state) => !state.activeStream)
    );
  }

  commandFailed(id: string, status: 'dispatch-failed' | 'timeout') {
    this.prune();
    const command = this.commands.get(id);
    if (!command) return;
    this.commands.delete(id);
    const state = this.controllers.get(command.controllerId);
    if (!state) return;
    state.touched = this.now();
    state.acknowledgements[command.channelId] = { id, status, receivedAt: new Date(this.now()).toISOString() };
    while (Object.keys(state.acknowledgements).length > MAX_CHANNELS)
      delete state.acknowledgements[Object.keys(state.acknowledgements)[0]];
  }

  command(controllerId: number, channelId: string, id: string) {
    this.prune();
    if (!identifier(channelId) || !identifier(id)) return;
    if (!this.controllers.has(controllerId) && this.controllers.size >= MAX_CONTROLLERS) return;
    const state = this.read(controllerId);
    state.touched = this.now();
    this.controllers.set(controllerId, state);
    const oldest = this.commands.keys().next().value;
    if (this.commands.size >= 1024 && oldest !== undefined) this.commands.delete(oldest);
    this.commands.set(id, { controllerId, channelId, at: this.now() });
  }

  /** The last heartbeat time without copying the whole diagnostics state, as `read(id).heartbeatAt`. */
  heartbeatAt(id: number): string | undefined {
    this.prune();
    return this.controllers.get(id)?.heartbeatAt;
  }

  read(id: number): RuntimeDiagnostics {
    this.prune();
    const state = this.controllers.get(id);
    return this.retained(state ? JSON.parse(JSON.stringify(state)) : this.empty());
  }

  protected empty(): RuntimeDiagnostics {
    return {
      touched: 0,
      inputs: {},
      outputs: {},
      measurements: {},
      cumulativeMeasurements: {},
      faults: {},
      acknowledgements: {},
      events: [],
      ...emptyStream(),
    };
  }

  /**
   * The copy `ingest` mutates and stores only once the message is admitted. It shares the immutable
   * sample, fault and acknowledgement records with the stored state instead of deep-copying them on
   * every message: those records are only ever replaced or deleted, never changed in place. Only the
   * containers a message can change are copied, so a rejected message still leaves no trace.
   */
  protected working(id: number): RuntimeDiagnostics {
    const state = this.controllers.get(id);
    if (!state) return this.retained(this.empty());
    // Stream admission mutates these two in place; `retained` copies the collections and events.
    return this.retained({ ...state, retiredStreams: [...state.retiredStreams], watermarks: { ...state.watermarks } });
  }

  /** Copies the per-channel collections (shallowly) and drops everything past the retention window. */
  protected retained(copy: RuntimeDiagnostics): RuntimeDiagnostics {
    const cutoff = this.now() - RETENTION_MS;
    for (const field of [
      'inputs',
      'outputs',
      'measurements',
      'cumulativeMeasurements',
      'faults',
      'acknowledgements',
    ] as const) {
      copy[field] = Object.assign(Object.create(null), copy[field]);
    }
    for (const collection of [
      copy.cumulativeMeasurements,
      copy.inputs,
      copy.outputs,
      copy.measurements,
      copy.faults,
      copy.acknowledgements,
    ]) {
      for (const key of Object.keys(collection))
        if (Date.parse(collection[key].receivedAt) < cutoff) delete collection[key];
    }
    copy.events = copy.events.filter((event) => Date.parse(event.receivedAt) >= cutoff);
    if (copy.rejection && Date.parse(copy.rejection.receivedAt) < cutoff) delete copy.rejection;
    return copy;
  }

  protected prune() {
    const cutoff = this.now() - RETENTION_MS;
    for (const [id, state] of this.controllers) if (state.touched < cutoff) this.controllers.delete(id);
    for (const [id, command] of this.commands) if (command.at < cutoff) this.commands.delete(id);
  }
}
