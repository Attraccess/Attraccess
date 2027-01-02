import { monotonicNow } from '../../monotonic-clock';
import { boundErrors } from '../bounded';
import { MAX_READINESS_ERROR_BYTES } from '../limits';
import { RuntimeModbusOutputPolling } from './modbus-output-polling';
import { type RuntimeState, type Snapshot, type ValidationError } from '../types';

type AcceptedConfiguration = NonNullable<RuntimeState['accepted']>;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export abstract class RuntimeStatePublication extends RuntimeModbusOutputPolling {
  protected async readAndPublishState(force: boolean): Promise<void> {
    const accepted = this.state.accepted;
    this.pruneModbusOutputSamples(accepted);
    const inputs: Record<string, boolean> = Object.create(null);
    const outputs: Record<string, boolean> = Object.create(null);
    const commandedOutputs: Record<string, boolean> = Object.create(null);
    const errors = accepted ? [...(this.options.device.validate?.(accepted.snapshot) ?? [])] : [];
    const supported = errors.length === 0;
    try {
      await this.options.device.checkAvailability?.();
    } catch (error) {
      errors.push({
        path: 'hardware',
        code: 'hardware_unavailable',
        message: `Check firmware profile, DIN/DOUT mounts and runtime UID permissions: ${errorMessage(error)}`,
      });
    }
    if (accepted && supported && !this.runtimeUpdateRequired && !this.runtimeFailsafePending) {
      const points = new Map(accepted.snapshot.physicalPoints.map((point) => [point.id, point]));
      for (const channel of accepted.snapshot.logicalChannels) {
        if (channel.enabled === false) continue;
        const output = channel.capabilities.includes('output');
        if (!output && !channel.capabilities.includes('input')) continue;
        if (output && typeof this.state.outputs[channel.id] === 'boolean')
          commandedOutputs[channel.id] = this.state.outputs[channel.id];
        const point = points.get(channel.physicalPointId);
        if (!point) continue;
        if (point.modbus) {
          this.collectModbusOutputSample(accepted, channel, point, outputs, errors);
          continue;
        }
        try {
          const value = await this.options.device.read(point);
          if (typeof value !== 'boolean') throw new Error('digital state requires a boolean value');
          (output ? outputs : inputs)[channel.id] = !output && channel.invert ? !value : value;
        } catch (error) {
          errors.push({
            path: channel.id,
            code: point.modbus ? 'modbus_read_failed' : 'digital_read_failed',
            message: errorMessage(error),
          });
        }
      }
    }
    // A read started on an old configuration must never populate the new revision.
    if (accepted !== this.state.accepted) return;
    const payload = this.statePayload(accepted, inputs, outputs, commandedOutputs, errors);
    this.options.onReadiness?.({ connected: this.connected, ...payload.readiness });
    const signature = JSON.stringify(payload);
    if (!force && signature === this.lastPublishedState) return;
    this.publishReadFaults(errors);
    let sent = false;
    // Stamped here so a resync knows exactly which samples the server will treat as older than this state.
    const stateAt = Date.now();
    await this.publishOperational(
      'state',
      payload,
      { retain: true },
      () => (sent = accepted === this.state.accepted),
      new Date(stateAt).toISOString(),
    );
    if (accepted !== this.state.accepted) return;
    this.lastPublishedState = signature;
    // The server re-evaluates a controller on these transitions; follow them with full measurement keyframes.
    const resyncKey = JSON.stringify([
      payload.connected,
      payload.revision,
      payload.contentHash,
      payload.readiness.hardwareAvailable,
    ]);
    if (sent && resyncKey !== this.lastStateResyncKey) {
      this.lastStateResyncKey = resyncKey;
      this.resyncMeasurements(stateAt);
    }
  }

  protected pruneModbusOutputSamples(accepted: AcceptedConfiguration | undefined): void {
    for (const [id, sample] of this.modbusOutputSamples)
      if (sample.revision !== accepted?.revision) this.modbusOutputSamples.delete(id);
  }

  /** Modbus outputs report the latest polled sample for this revision instead of reading the bus. */
  protected collectModbusOutputSample(
    accepted: AcceptedConfiguration,
    channel: Snapshot['logicalChannels'][number],
    point: Snapshot['physicalPoints'][number],
    outputs: Record<string, boolean>,
    errors: ValidationError[],
  ): void {
    const sample = this.modbusOutputSamples.get(channel.id);
    const device = accepted.snapshot.modbus?.devices.find((item) => item.id === point.modbus?.deviceId);
    const maxAge = (device?.pollIntervalMs ?? 5000) * 2;
    if (sample?.revision === accepted.revision) {
      if (sample.error) errors.push({ path: channel.id, code: 'modbus_read_failed', message: sample.error });
      else if (
        monotonicNow() - sample.acquiredAt <= maxAge &&
        sample.commanded === this.state.outputs[channel.id] &&
        typeof sample.value === 'boolean'
      )
        outputs[channel.id] = sample.value;
    }
  }

  protected statePayload(
    accepted: AcceptedConfiguration | undefined,
    inputs: Record<string, boolean>,
    outputs: Record<string, boolean>,
    commandedOutputs: Record<string, boolean>,
    errors: ValidationError[],
  ) {
    return {
      connected: this.connected,
      revision: accepted?.revision ?? null,
      contentHash: accepted?.contentHash ?? null,
      inputs,
      outputs,
      commandedOutputs,
      manualOutputChannelIds: (this.state.manualOutputChannelIds ?? []).filter((id) =>
        accepted?.snapshot.logicalChannels.some(
          (channel) => channel.id === id && channel.capabilities.includes('output'),
        ),
      ),
      readiness: {
        ...(this.runtimeUpdateRequired || this.runtimeFailsafePending ? { runtimeUpdate: true } : {}),
        configurationAccepted: Boolean(accepted),
        hardwareAvailable: !errors.some((error) => error.code !== 'modbus_read_failed'),
        // A peripheral bus fault remains a channel diagnostic, not a failure
        // of the controller/runtime proof used for commissioning and updates.
        ready:
          !this.runtimeUpdateRequired &&
          !this.runtimeFailsafePending &&
          Boolean(accepted) &&
          !errors.some((error) => error.code !== 'modbus_read_failed') &&
          this.connected,
        ...(() => {
          const bounded = boundErrors(errors, Infinity, MAX_READINESS_ERROR_BYTES);
          return { errors: bounded.errors, ...(bounded.omitted ? { omittedErrors: bounded.omitted } : {}) };
        })(),
      },
    };
  }

  protected publishReadFaults(errors: ValidationError[]): void {
    for (const error of errors) {
      if (error.code === 'digital_read_failed' || error.code === 'modbus_read_failed')
        void this.publishFault(error.path, { code: error.code, message: error.message }).catch(() => undefined);
    }
  }

  protected requestStatePublication(): void {
    if (this.statePublication) {
      this.stateRefreshRequested = true;
      this.forceStateRefresh = true;
      return;
    }
    void this.publishState().catch(() => undefined);
  }

  protected publishState(force = true): Promise<void> {
    this.stateRefreshRequested = true;
    this.forceStateRefresh ||= force;
    if (!this.statePublication) {
      this.statePublication = Promise.resolve()
        .then(async () => {
          while (this.stateRefreshRequested) {
            const refreshForced = this.forceStateRefresh;
            this.stateRefreshRequested = false;
            this.forceStateRefresh = false;
            await this.readAndPublishState(refreshForced);
          }
        })
        .finally(() => {
          this.statePublication = undefined;
          if (this.stateRefreshRequested) this.requestStatePublication();
        });
    }
    return this.statePublication;
  }
}
