import {
  BOUNDED_MESSAGES_CAPABILITY,
  DROP_REASONS,
  LAST_WILL_TOPIC,
  type DropReason,
} from '../../../shared/capabilities';
import { CONTROLLER_CLOCK_TOLERANCE_MS } from '../../../shared/clock';
import { parseLastWill, STALE_AFTER_MS } from '../../controllers/presence';
import { parseObject, parseOperationalPayload, type WagoOperationalMessage } from '../../protocol/index';
import { admitEnvelope, canonicalEnvelope, emptyStream, sourceTime, validEnvelope } from './envelope';
import type { ChannelSample, ControllerValues, ValueChange } from './model';

export const MAX_CHANNELS = 256;
const MAX_RETIRED_STREAMS = 128;
/** How long a fault is shown after it was last reported. */
const FAULT_RETENTION_MS = 15 * 60_000;

const STATE_READ_FAULTS = ['modbus_read_failed', 'digital_read_failed'];
const MEASUREMENT_READ_FAULTS = ['measurement_read_failed', 'modbus_read_failed', 'modbus_rtu_quarantined'];
/** Anything else a device sends as a fault code is not repeated to users. */
const FAULT_CODES = new Set([
  ...STATE_READ_FAULTS,
  ...MEASUREMENT_READ_FAULTS,
  'device_write_failed',
  'feedback_mismatch',
  'feedback_read_failed',
]);

type State = Extract<WagoOperationalMessage, { category: 'state' }>;
type ChannelMessage = Extract<WagoOperationalMessage, { category: 'measurement' | 'fault' }>;

const emptyValues = (): ControllerValues => ({
  ...emptyStream(),
  notBefore: 0,
  inputs: new Map(),
  outputs: new Map(),
  measurements: new Map(),
  faults: new Map(),
});

const connectionLost = ({ connection, lostConnection }: ControllerValues) =>
  lostConnection !== undefined && (connection ?? 0) <= lostConnection;

const invalidate = (...collections: Array<Map<string, ChannelSample>>) => {
  for (const samples of collections) for (const sample of samples.values()) sample.invalidated = true;
};

const faultCode = (fault: ChannelSample | undefined) => {
  const code = (fault?.value as { code?: string } | undefined)?.code;
  return code === undefined ? undefined : FAULT_CODES.has(code) ? code : 'runtime_fault';
};

const put = (samples: Map<string, ChannelSample>, sample: ChannelSample) => {
  samples.set(sample.channelId, sample);
  if (samples.size > MAX_CHANNELS) samples.delete(samples.keys().next().value as string);
};

/** Drop counters are read only from a runtime that advertises the capability, and only known reasons. */
function heartbeatDropCounts(data: Record<string, unknown>): Record<DropReason, number> | undefined {
  const counts = data.dropCounts as Record<string, unknown> | undefined;
  if (!Array.isArray(data.capabilities) || !data.capabilities.includes(BOUNDED_MESSAGES_CAPABILITY)) return undefined;
  const valid = DROP_REASONS.every((reason) => {
    const value = counts?.[reason];
    return Number.isSafeInteger(value) && (value as number) >= 0;
  });
  return valid
    ? (Object.fromEntries(DROP_REASONS.map((reason) => [reason, counts?.[reason]])) as Record<DropReason, number>)
    : undefined;
}

/**
 * The one record of what the controllers say: which of their messages are admitted, and the last values. Every
 * subscription feeds it, so a message delivered twice is admitted once.
 */
export class WagoLiveStore {
  private readonly controllers = new Map<number, ControllerValues>();
  private readonly listeners = new Set<(change: ValueChange) => void>();

  /** How long a controller may be silent; whoever knows its runtime says so. */
  staleAfter: (controllerId: number) => number = () => STALE_AFTER_MS;

  constructor(private readonly warn: (message: string) => void = () => undefined) {}

  onChange(listener: (change: ValueChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** What is known about the controller. Do not change it. */
  read(id: number): Readonly<ControllerValues> {
    return this.controllers.get(id) ?? emptyValues();
  }

  heartbeatAt(id: number): string | undefined {
    return this.controllers.get(id)?.heartbeatAt;
  }

  /** True when the controller reported itself since `since` and says its onboard hardware answers. */
  reportedSince(id: number, since: number): boolean {
    const values = this.controllers.get(id);
    if (!values?.state || connectionLost(values) || (values.heartbeatReceivedAt ?? 0) <= since) return false;
    return values.state.connected && values.state.hardwareAvailable === true;
  }

  /** True while the last will of the controller's newest connection is the latest news from it. */
  connectionLost(id: number): boolean {
    const values = this.controllers.get(id);
    return !!values && connectionLost(values);
  }

  /** The faults reported lately, with the codes that may be shown. */
  faults(id: number): Array<{ channelId: string; code: string; receivedAt: string }> {
    const cutoff = Date.now() - FAULT_RETENTION_MS;
    return [...this.read(id).faults.values()]
      .filter((fault) => fault.receivedAt >= cutoff)
      .map((fault) => ({
        channelId: fault.channelId,
        code: faultCode(fault) as string,
        receivedAt: new Date(fault.receivedAt).toISOString(),
      }));
  }

  forget(id: number): void {
    this.controllers.delete(id);
  }

  /** Takes a message from `<controller topic>/<kind>`; false when it is not admitted. */
  ingest(id: number, kind: string, payload: Buffer): boolean {
    if (kind === LAST_WILL_TOPIC) return this.lastWill(id, payload);
    if (kind === 'heartbeat') return this.heartbeat(id, payload);
    if (kind !== 'state' && kind !== 'measurements' && kind !== 'faults') return false;
    let message: WagoOperationalMessage;
    try {
      message = parseOperationalPayload(kind, payload);
    } catch (error) {
      this.warn(`Ignoring invalid WAGO event: ${String(error)}`);
      return false;
    }
    if (Date.parse(message.timestamp) > Date.now() + CONTROLLER_CLOCK_TOLERANCE_MS) {
      this.warn(`Ignoring WAGO event beyond the clock-skew tolerance of controller ${id}`);
      return false;
    }
    const values = this.record(id);
    if (!this.admit(id, values, message, kind)) return false;
    if (message.category === 'state') this.applyState(id, values, message);
    else if (message.category !== 'acknowledgement') this.applyChannelMessage(id, values, message);
    return true;
  }

  private record(id: number): ControllerValues {
    const values = this.controllers.get(id) ?? emptyValues();
    this.controllers.set(id, values);
    return values;
  }

  private emit(change: ValueChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }

  private admit(id: number, values: ControllerValues, data: object, kind: string): boolean {
    if (values.trackingExhausted) return false;
    const { streamId, timestamp, connection } = data as { streamId: string; timestamp: string; connection?: number };
    const stream = streamId.toLowerCase();
    const replaces = values.activeStream !== undefined && values.activeStream !== stream;
    const admission =
      replaces && (sourceTime(timestamp) as number) <= values.lastSourceTime
        ? 'rejected'
        : admitEnvelope(values, data as Record<string, unknown>, kind, Date.now(), {
            anyFirstState: true,
            maxRetired: MAX_RETIRED_STREAMS,
          });
    if (admission === 'rejected') {
      // The admission may just have given up on the controller.
      if ((values as ControllerValues).trackingExhausted) {
        this.warn(`WAGO stream history exhausted for controller ${id}; refusing further samples`);
        invalidate(values.inputs, values.outputs, values.measurements);
        this.emit({ controllerId: id });
      } else if (values.activeStream !== stream)
        this.warn(`Ignoring unestablished or retired WAGO stream of controller ${id}`);
      return false;
    }
    if (admission === 'restart') {
      this.restart(values, replaces ? (sourceTime(timestamp) as number) : 0);
      // A state message is reported by what it says; a heartbeat alone says only that the last boot is over.
      if (replaces && kind === 'heartbeat') this.emit({ controllerId: id });
    }
    if (Number.isSafeInteger(connection)) values.connection = Math.max(values.connection ?? 0, connection as number);
    return true;
  }

  /** Nothing of the previous boot counts any more. */
  private restart(values: ControllerValues, notBefore: number): void {
    values.notBefore = notBefore;
    values.connection = undefined;
    values.lostConnection = undefined;
    values.heartbeatAt = undefined;
    values.heartbeatReceivedAt = undefined;
    invalidate(values.inputs, values.outputs, values.measurements);
  }

  private heartbeat(id: number, payload: Buffer): boolean {
    let data: Record<string, unknown>;
    try {
      data = parseObject(payload, 'heartbeat');
    } catch {
      return false;
    }
    const values = this.record(id);
    const canonical = canonicalEnvelope(data, 'heartbeat');
    if (canonical) {
      if (!validEnvelope(data, Date.now()) || !this.admit(id, values, data, 'heartbeat')) return false;
    } else if (typeof data.sequence === 'number') {
      if (data.sequence < (values.legacyHeartbeatSequence ?? 0)) return false;
      values.legacyHeartbeatSequence = data.sequence;
    }
    values.heartbeatAt = canonical ? (data.timestamp as string) : new Date().toISOString();
    values.heartbeatReceivedAt = Date.now();
    values.dropCounts = heartbeatDropCounts(data);
    return true;
  }

  /** The broker published the controller's last will: nothing from that connection is current any more. */
  private lastWill(id: number, payload: Buffer): boolean {
    const will = parseLastWill(payload);
    const values = this.controllers.get(id);
    if (!will || !values || values.activeStream !== will.streamId || (values.connection ?? 0) > will.connection)
      return false;
    values.lostConnection = will.connection;
    invalidate(values.inputs, values.outputs, values.measurements);
    this.emit({ controllerId: id, interrupted: true });
    return true;
  }

  private applyState(id: number, values: ControllerValues, message: State): void {
    const epoch = () =>
      JSON.stringify([
        values.state?.connected,
        values.state?.revision,
        values.state?.contentHash,
        values.state?.hardwareAvailable,
        connectionLost(values),
      ]);
    const silent = !!values.state && Date.now() - Date.parse(values.state.timestamp) > this.staleAfter(id);
    const before = epoch();
    values.state = {
      streamId: message.streamId,
      timestamp: message.timestamp,
      connected: message.connected,
      // A state without readiness says nothing about the hardware.
      hardwareAvailable: message.readiness?.hardwareAvailable ?? values.state?.hardwareAvailable,
      revision: message.revision,
      contentHash: message.contentHash,
      manualOutputChannelIds: message.manualOutputChannelIds ?? [],
    };
    if (silent || before !== epoch()) {
      values.notBefore = Math.max(values.notBefore, Date.parse(message.timestamp));
      invalidate(values.measurements);
    }
    // A state message is a complete snapshot. Missing values are unavailable, never held as current.
    for (const [samples, reported] of [
      [values.inputs, message.inputs ?? {}],
      [values.outputs, message.outputs],
    ] as const) {
      invalidate(samples);
      for (const [channelId, value] of Object.entries(reported).slice(0, MAX_CHANNELS)) {
        put(samples, {
          ...this.sample(id, channelId, message),
          category: 'state',
          value,
          revision: message.revision,
          contentHash: message.contentHash,
        });
        if (STATE_READ_FAULTS.includes(faultCode(values.faults.get(channelId)) as string))
          values.faults.delete(channelId);
      }
    }
    this.emit({ controllerId: id });
  }

  private applyChannelMessage(id: number, values: ControllerValues, message: ChannelMessage): void {
    const { channelId } = message;
    const sample = this.sample(id, channelId, message);
    if (message.category === 'fault') {
      const fault: ChannelSample = { ...sample, category: 'fault', value: message };
      put(values.faults, fault);
      this.emit({ controllerId: id, channelId, fault });
      return;
    }
    const time = Date.parse(message.timestamp);
    put(values.measurements, {
      ...sample,
      category: 'measurement',
      value: message.value,
      unit: message.unit,
      kind: message.kind,
      invalidated: time < values.notBefore || values.state?.hardwareAvailable === false,
    });
    const fault = values.faults.get(channelId);
    if (fault && MEASUREMENT_READ_FAULTS.includes(faultCode(fault) as string) && time > Date.parse(fault.timestamp))
      values.faults.delete(channelId);
    this.emit({ controllerId: id, channelId });
  }

  private sample(controllerId: number, channelId: string, { timestamp, sequence, streamId }: WagoOperationalMessage) {
    return { controllerId, channelId, timestamp, sequence, streamId, receivedAt: Date.now() };
  }
}
