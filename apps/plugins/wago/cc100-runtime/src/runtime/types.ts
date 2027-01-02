import type { ModbusConfiguration, ModbusPoint } from '../../../modbus/model';
import type { MessageSlot } from '../transport/admission';
export type DisconnectPolicy = { mode: 'hold' | 'immediate' | 'watchdog'; timeoutMs?: number };

export type Snapshot = {
  version: number;
  modbus?: ModbusConfiguration;
  physicalPoints: Array<{
    id: string;
    hardwareProfile: '751-9301' | '879-3000' | '879-1300' | 'modbus';
    channel: number;
    modbus?: ModbusPoint;
  }>;
  logicalChannels: Array<{
    id: string;
    physicalPointId: string;
    profile: string;
    capabilities: string[];
    /** Only Modbus measurement channels may be disabled; absent means enabled. */
    enabled?: false;
    invert?: boolean;
    disconnectPolicy: DisconnectPolicy;
    range?: { minimum: number; maximum: number };
    pulse?: { durationMs: number };
    guard?: { channelId: string; when: 'on' | 'off' };
    feedback?: { channelId: string; expected: 'match' | 'inverse'; timeoutMs: number };
    measurement?: { unit: string; scale: number; offset: number; kind?: 'live' | 'cumulative' };
  }>;
};

export type ValidationError = { path: string; code: string; message: string };

export type PulseRoute = {
  channel: Snapshot['logicalChannels'][number];
  point: Snapshot['physicalPoints'][number];
  snapshot: Snapshot;
};

export type RuntimeState = {
  credentials?: { username: string; password: string; prefix?: string; credentialEpoch?: string };
  credentialRotation?: { revision: number; token: string };
  accepted?: { revision: number; contentHash: string; snapshot: Snapshot };
  outputs: Record<string, boolean>;
  manualOutputChannelIds?: string[];
  uncertainOutputChannelIds?: string[];
  /** Legacy shutdown obligations, migrated to captured routes on startup. */
  pendingPulseChannelIds?: string[];
  pendingPulseRoutes?: PulseRoute[];
  commandIds: string[];
  commandExpiries?: Record<string, string>;
  /** Epoch milliseconds the current link outage began, kept while a disconnect watchdog is running. */
  outageStartedAt?: number;
  /** Highest reserved operational sequence; skipped unused values are intentional. */
  sequence?: number;
};

/** Frees the subscription's handling slot early, for handlers that hand their work to a queue. */
export type { MessageSlot };

export type SubscribeOptions = {
  /** Larger payloads are dropped, counted and never decoded. */
  maxBytes: number;
};

export interface Transport {
  publish(topic: string, payload: unknown, options?: { retain?: boolean }): Promise<void>;
  subscribe(
    topic: string,
    listener: (payload: Buffer, slot: MessageSlot) => void | Promise<void>,
    options?: SubscribeOptions,
  ): Promise<void>;
  /** Messages dropped before handling, by reason. Absent on transports without admission control. */
  dropCounts?(): Record<string, number>;
}

/** Optional absolute expiry also travels to a subprocess's final pre-send check. */
export type WriteAdmission = (() => void) & { expiresAt?: number };
export type MeasurementReading = { pointId: string } & (
  { ok: true; raw: boolean | number; timestamp: string } | { ok: false; error: unknown }
);

export interface DeviceAdapter {
  configure?(snapshot: Snapshot): void;
  /** Prepare may throw; the returned synchronous installation must not throw. */
  prepareConfiguration?(snapshot: Snapshot): () => void;
  /** Retain the original route for pulse completion across configuration changes. */
  captureWrite?(point: Snapshot['physicalPoints'][number], snapshot: Snapshot): (value: boolean) => Promise<void>;
  suspend?(): () => void;
  measurementSource?(point: Snapshot['physicalPoints'][number]): string;
  /** `now` is `monotonicNow()`, never the wall clock. */
  shouldPoll?(point: Snapshot['physicalPoints'][number], now: number): boolean;
  /** Sweep-local bulk reads; timestamps belong to the actual hardware acquisition. */
  readMeasurements?(points: Snapshot['physicalPoints']): AsyncGenerator<MeasurementReading>;
  /**
   * False only when a failed write provably never reached the device: its uncertainty and its pulse shutoff are then
   * dropped. True whenever that is not certain.
   */
  writeMayHaveBeenTransmitted?(error: unknown): boolean;

  validate?(snapshot: Snapshot): ValidationError[];
  checkAvailability?(): Promise<void>;
  write(point: Snapshot['physicalPoints'][number], value: boolean, admit?: WriteAdmission): Promise<void>;
  read(point: Snapshot['physicalPoints'][number]): Promise<boolean | number>;
  readOutput?(point: Snapshot['physicalPoints'][number]): Promise<boolean>;
}

export interface StateStore {
  load(): Promise<RuntimeState>;
  save(state: RuntimeState): Promise<void>;
}

/** A write was refused before physical transmission. */
export class WriteAdmissionError extends Error {
  constructor(readonly code: 'expired' | 'outage_ended' | 'runtime_update') {
    super(
      code === 'runtime_update'
        ? 'Runtime update required; commands resume once the server has confirmed the runtime'
        : code === 'expired'
          ? 'command has expired'
          : 'disconnect outage has ended',
    );
  }
}
