import { randomUUID } from 'node:crypto';
import { OutputController } from '../outputs/controller';
import { DiscoveryClaim } from './identity/protocol';
import { type ConnectionIdentity } from './identity/last-will';
import {
  type DeviceAdapter,
  type MessageSlot,
  type RuntimeState,
  type StateStore,
  type Transport,
  type ValidationError,
} from './types';
export type RuntimeReadiness = {
  connected: boolean;
  configurationAccepted: boolean;
  hardwareAvailable: boolean;
  ready: boolean;
};

export abstract class RuntimeContext {
  protected state: RuntimeState = { outputs: {}, commandIds: [], commandExpiries: {} };

  protected connected = true;

  protected loaded = false;

  protected configurationPending = false;

  /** Set once the controller is being removed: its outputs stay off and the link policies no longer apply. */
  protected decommissioning = false;

  /** A shutoff failed while the link was down and is still outstanding. */
  protected runtimeFailsafePending = false;

  /** No commands, configurations or polling: an output may not be in its safe state, or the controller is removed. */
  protected get workBlocked(): boolean {
    return this.decommissioning || this.runtimeFailsafePending;
  }

  protected measurementsPending = false;

  protected readonly streamId: string;

  protected connectionPolicies = Promise.resolve();

  protected readonly inFlightCommandIds = new Set<string>();

  protected readonly outputs: OutputController;

  protected configurationUpdates = Promise.resolve();

  protected statePublication?: Promise<void>;

  protected stateRefreshRequested = false;

  protected forceStateRefresh = false;

  protected operationalPublications = Promise.resolve();

  protected statePersistence = Promise.resolve();

  protected lastPublishedState?: string;

  protected polling = false;

  protected readonly pollingModbusOutputConnections = new Set<string>();

  protected heartbeatPublication?: Promise<void>;

  protected heartbeatRefreshRequested = false;

  protected sequence = 0;

  protected reservedSequence = 0;

  protected initialSequence = 0;

  protected readonly categorySequences = new Map<string, number>();

  protected readonly pendingFaults = new Set<string>();

  /** Last measurement the broker accepted per channel; reportedAt is that sample's acquisition time (ms). */
  protected readonly measurementRecords = new Map<
    string,
    { value: number; unit: string; kind: string; reportedAt: number }
  >();

  /** Last measurement fault published per channel, suppressing identical repeats. */
  protected readonly measurementFaultRecords = new Map<string, { code: string; reportedAt: number }>();

  /** Bumped on every resync so a publish that was in flight cannot restore a cleared record. */
  protected measurementGeneration = 0;

  /** Accepted revision/hash the measurement records belong to. */
  protected measurementConfigurationKey?: string;

  /** connected/revision/contentHash/hardwareAvailable of the last published state message. */
  protected lastStateResyncKey?: string;

  /**
   * Timestamp (ms) of the last state message that triggered a resync. The server refuses samples taken
   * at or before it, so only later samples may suppress their successors.
   */
  protected measurementsAcquiredAfter = -Infinity;

  protected readonly modbusOutputSamples = new Map<
    string,
    { revision: number; value?: boolean; error?: string; acquiredAt: number; commanded: boolean | undefined }
  >();

  constructor(
    protected readonly options: {
      hardwareId: string;
      prefix: string;
      pairingCode: string;
      enrollmentSecret?: string;
      store: StateStore;
      transport: Transport;
      device: DeviceAdapter;
      /** Shared with the transport owner, which counts the connections and registers each one's last will. */
      connectionIdentity?: ConnectionIdentity;
      /** Observes every evaluated readiness, including unchanged/unpublished ones. */
      onReadiness?: (readiness: RuntimeReadiness) => void;
      /** The broker acknowledged a heartbeat. */
      onHeartbeat?: () => void;
    },
  ) {
    this.streamId = options.connectionIdentity?.streamId ?? randomUUID();
    this.outputs = new OutputController({
      device: options.device,
      getSnapshot: () => this.state.accepted?.snapshot,
      getState: () => this.state,
      saveState: () => this.saveState(),
      publishState: () => this.requestStatePublication(),
      publishFault: (channelId, error) => this.publishFault(channelId, error),
      feedbackEnabled: () => !this.workBlocked,
    });
  }
  /**
   * Full resync: the next fresh acquisition of every channel is published, and faults are reported again.
   * `acquiredAfter` is the timestamp of the state message that caused it, when there is one.
   */
  protected resyncMeasurements(acquiredAfter?: number): void {
    this.measurementRecords.clear();
    this.measurementFaultRecords.clear();
    this.measurementGeneration++;
    if (acquiredAfter !== undefined) this.measurementsAcquiredAfter = acquiredAfter;
  }

  abstract start(activateConnectionHandling?: () => Promise<void>): Promise<void>;
  abstract receiveClaim(credentials: DiscoveryClaim): Promise<void>;
  abstract receiveDiscoveryClaim(payload: Buffer): Promise<DiscoveryClaim | undefined>;
  abstract publishDiscoveryAnnouncement(sequence?: number): Promise<void>;
  abstract discoveryClaimTopic(): string;
  abstract receiveDesired(payload: Buffer): Promise<void>;
  abstract receiveCommand(payload: Buffer, slot?: MessageSlot): Promise<void>;
  abstract setConnected(connected: boolean): Promise<void>;
  abstract publishHeartbeat(ignoreStatePublicationFailure?: boolean): Promise<void>;
  abstract publishMeasurements(): Promise<void>;
  abstract pollInputs(): Promise<void>;
  protected abstract requestStatePublication(): void;
  protected abstract publishState(force?: boolean): Promise<void>;
  abstract pollModbusOutputs(): Promise<void>;
  protected abstract readAndPublishState(force: boolean): Promise<void>;
  protected abstract publishReport(revision: number, contentHash: string, errors: ValidationError[]): Promise<void>;
  protected abstract reportRejected(revision: number, contentHash: string, errors: ValidationError[]): Promise<void>;
  protected abstract publishFault(channelId: string, error: unknown): Promise<void>;
  protected abstract acknowledge(
    id: string,
    status: 'accepted' | 'duplicate' | 'rejected',
    error?: string,
    code?: string,
  ): Promise<void>;
  protected abstract publishOperational(
    suffix: string,
    payload: Record<string, unknown>,
    options?: { retain?: boolean },
    isCurrent?: () => boolean,
    timestamp?: string,
  ): Promise<void>;
  protected abstract saveState(): Promise<void>;
  protected abstract queueStateUpdate(update: () => Promise<void>): Promise<void>;
  protected abstract topic(suffix: string): string;
  protected abstract discoveryTopic(): string;
  protected abstract desiredTopic(): string;
  protected abstract commandTopic(): string;
  protected abstract applyOutputPolicies(): Promise<void>;
  protected abstract retryOutputPolicies(): Promise<void>;
  protected abstract releaseFailedWrite(id: string, channelId: string): Promise<{ error: string; code: string }>;
  protected abstract releaseCommand(id: string): Promise<void>;
  protected abstract pruneCommandExpiries(): void;
  protected abstract runConfigurationUpdate<T>(operation: () => Promise<T>): Promise<T>;
}
