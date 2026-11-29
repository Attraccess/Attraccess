import { randomUUID } from 'node:crypto';
// The standalone runtime bundles the plugin-owned measurement contract.
// The API and standalone runtime enforce the same configured output behavior.
import { validateDesired } from './runtime/configuration/validation';
import { MAX_COMMAND_BYTES, MAX_DESIRED_BYTES } from './runtime/limits';
import { RuntimeTelemetry } from './runtime/telemetry/telemetry';

export { hash, PROTOCOL_VERSION, validateDesired, validateSnapshot } from './runtime/configuration/validation';
export { MAX_PENDING_CHANNEL_WRITES } from './outputs/controller';
export type { DeviceAdapter, RuntimeState, Snapshot, Transport, ValidationError } from './runtime/types';
export { JsonStateStore } from './runtime/state-store';

export class WagoRuntime extends RuntimeTelemetry {
  /**
   * Loads the persisted state and brings the outputs in line with the link. It needs no broker: a process that restarts
   * during an outage still applies the disconnect policies, including a watchdog deadline that is already running.
   */
  public async restore(): Promise<void> {
    await this.ensureLoaded();
    await this.retryOutputPolicies();
  }

  /**
   * The controller is being removed and its process stops for good: every output switches off, whatever its disconnect
   * policy, and from now on nothing (commands, configurations, a confirmed image) switches one on again. Rejects when
   * an output could not be switched off.
   */
  public async decommission(): Promise<void> {
    this.decommissioning = true;
    this.runtimeFailsafePending = true;
    this.runtimeUpdateRequired = true;
    await this.ensureLoaded();
    if (!(await this.outputs.applyDecommission())) throw new Error('An output could not be switched off for removal');
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) await (this.loading ??= this.load().finally(() => (this.loading = undefined)));
  }

  private loading?: Promise<void>;

  private async load(): Promise<void> {
    this.state = await this.options.store.load();
    this.sequence = this.state.sequence ?? 0;
    this.reservedSequence = this.sequence;
    this.initialSequence = 0;
    if (this.state.accepted) {
      // Keep operating configurations written by older runtime versions alive. New
      // desired configurations reject invalid measurement metadata, but a persisted
      // legacy transform is handled by the measurement fault path instead of making
      // the controller unavailable after a restart.
      // Limits only gate new revisions, so they are not part of this check.
      const errors = validateDesired({ protocolVersion: 1, ...this.state.accepted }).filter(
        ({ code }) => code !== 'invalid_measurement',
      );
      if (errors.length) throw new Error('persisted configuration is invalid');
      this.options.device.configure?.(this.state.accepted.snapshot);
    }
    this.outputs.recoverPulses();
    this.loaded = true;
  }

  public async start(activateConnectionHandling?: () => Promise<void>): Promise<void> {
    // Startup can be interrupted by a missing MQTT acknowledgement. Retry only
    // unfinished subscriptions, preserving the loaded state and sequence counters.
    await this.restore();
    if (!this.desiredSubscribed) {
      // Desired messages are admitted concurrently on purpose: a runtime-update message must raise its
      // gate while earlier configurations still wait for the update lock, so they are skipped.
      // Each one is decoded only under that lock, so at most one parsed configuration is held.
      await this.options.transport.subscribe(this.desiredTopic(), (payload) => this.receiveDesired(payload), {
        maxBytes: MAX_DESIRED_BYTES,
      });
      this.desiredSubscribed = true;
    }
    if (!this.commandsSubscribed) {
      await this.options.transport.subscribe(
        this.commandTopic(),
        (payload, slot) => this.receiveCommand(payload, slot),
        {
          maxBytes: MAX_COMMAND_BYTES,
        },
      );
      this.commandsSubscribed = true;
    }
    await this.retryCredentialRotationSubscription();
    await activateConnectionHandling?.();
    await this.publishHeartbeat(true);
  }

  async setConnected(connected: boolean): Promise<void> {
    // Measurements the broker accepted before a connection change may not have reached the server.
    this.resyncMeasurements();
    // The server invalidates samples on the first state after an outage. A disconnected state never
    // reaches it, so that state can carry an unchanged resync key; it must still be followed by keyframes.
    this.lastStateResyncKey = undefined;
    if (!connected && this.options.runtimeImageId) {
      this.runtimePolicyToken = randomUUID();
      this.runtimeUpdateRequired = true;
      this.runtimeImageMismatch = false;
    }
    if (!this.loaded) {
      this.connected = connected;
      return;
    }
    const transition = this.connectionPolicies.then(async () => {
      this.connected = connected;
      await this.applyOutputPolicies();
    });
    this.connectionPolicies = transition.catch(() => undefined);
    await transition;
    // Connection callbacks must complete after the hardware policy. Otherwise a
    // stalled MQTT state publish can delay a following disconnect shutdown.
    this.requestStatePublication();
    if (connected && this.options.runtimeImageId) void this.publishHeartbeat(true).catch(() => undefined);
  }

  protected desiredSubscribed = false;
  protected commandsSubscribed = false;
}

export { CAPABILITIES, type DiscoveryClaim } from './runtime/identity/protocol';
