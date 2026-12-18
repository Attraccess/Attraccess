// The read node: one value of a device, asked of it now or as it was last reported. A device that does not answer is
// unavailable, and an older value is only ever the last known one.
import {
  unavailableReading,
  type DeviceDescription,
  type DeviceReading,
  type DeviceState,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, Logger } from '@nestjs/common';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceTargetGoneError, GONE, NOT_CONFIGURED } from '../errors';
import { within } from '../model/deadline';
import { partOf, stateOf } from '../model/device-model';
import { asksDevice, deviceRefOf, stateRefOf, type Config, type DeviceRef } from '../model/node-config';
import { stateResult, type StateResult } from '../model/node-result';
import type { DeviceStateRef } from '@attraccess/plugins-backend-sdk';
import { DeviceProviderRegistry, DeviceProviderUnavailableError } from '../provider-registry.service';

/** Everything a read may take, looking the device up included. */
export const READ_BUDGET_MS = 5_000;

@Injectable()
export class DeviceReadService {
  private readonly logger = new Logger(DeviceReadService.name);

  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly devices: DeviceWatchService,
  ) {}

  /** Throws when the node is not configured, or its device, part or state is gone. */
  async read(config: Config): Promise<StateResult> {
    const [device, ref] = [deviceRefOf(config), stateRefOf(config)];
    if (!device || !ref) throw new Error(NOT_CONFIGURED);
    const deadline = Date.now() + READ_BUDGET_MS;
    let description: DeviceDescription | null;
    try {
      const found = await within(
        READ_BUDGET_MS,
        this.registry.describe(device.provider, device.deviceId).then((value) => ({ value })),
      );
      if (!found) return stateResult(device, ref, unavailableReading('timeout'), null);
      description = found.value;
    } catch (error) {
      if (!(error instanceof DeviceProviderUnavailableError)) throw error;
      // What is still known about the device is kept as the last known value.
      const model = this.devices.model(device.provider, device.deviceId);
      const held = model?.latest(ref.part, ref.state) ?? null;
      return stateResult(device, ref, unavailableReading(error.reason, held), model?.description?.name);
    }
    const state = definitionOf(description, ref);
    const reading = await this.readingOf(device, ref, state, asksDevice(config, state), deadline);
    return stateResult(device, ref, reading, description?.name);
  }

  /**
   * One value of a device that was just looked up, asked of the device when it can be asked. Throws when its part or
   * state is gone.
   */
  async readDescribed(device: DeviceRef, ref: DeviceStateRef, description: DeviceDescription): Promise<DeviceReading> {
    const state = definitionOf(description, ref);
    return this.readingOf(device, ref, state, state.readable === true, Date.now() + READ_BUDGET_MS);
  }

  private readingOf(
    device: DeviceRef,
    ref: DeviceStateRef,
    state: DeviceState,
    fromDevice: boolean,
    deadline: number,
  ): Promise<DeviceReading> {
    return fromDevice ? this.fromDevice(device, ref, state, deadline) : this.lastReported(device, ref, state, deadline);
  }

  private async fromDevice(
    device: DeviceRef,
    { part, state }: DeviceStateRef,
    definition: DeviceState,
    deadline: number,
  ): Promise<DeviceReading> {
    const unit = definition.unit ?? null;
    const before = () => this.devices.model(device.provider, device.deviceId)?.latest(part, state) ?? null;
    const missing = (reason: string) => {
      const reading = unavailableReading(reason, before());
      return reading.unit === null ? { ...reading, unit } : reading;
    };
    const { provider } = this.registry.require(device.provider);
    if (!provider.read) return missing('not_reported');
    const timeoutMs = Math.max(1, deadline - Date.now());
    try {
      const answer = await within(timeoutMs, provider.read({ deviceId: device.deviceId, part, state, timeoutMs }));
      if (!answer) return missing('timeout');
      if (!answer.available && answer.lastKnown === null) {
        return { ...answer, unit: answer.unit ?? unit, lastKnown: missing(answer.reason ?? 'not_reported').lastKnown };
      }
      const reading = answer.unit === null ? { ...answer, unit } : answer;
      this.devices.learn(device, { part, state, reading });
      return reading;
    } catch (error) {
      this.logger.warn(`${provider.name} could not read "${state}" of the device ${device.deviceId}: ${String(error)}`);
      return missing('provider_unavailable');
    }
  }

  private async lastReported(
    { provider, deviceId }: DeviceRef,
    ref: DeviceStateRef,
    definition: DeviceState,
    deadline: number,
  ): Promise<DeviceReading> {
    const limitMs = Math.max(0, deadline - Date.now());
    const found = await this.devices.until(provider, deviceId, [ref], limitMs, (model) => {
      if (!model.known && model.interruption === null) return null;
      return { reading: model.latest(ref.part, ref.state) };
    });
    return (
      found?.reading ??
      unavailableReading(found ? 'provider_unavailable' : 'timeout', null, { unit: definition.unit ?? null })
    );
  }
}

/** The state a node names. Throws when it, its part or its device is gone. */
export function definitionOf(description: DeviceDescription | null, ref: DeviceStateRef): DeviceState {
  if (!description) throw new DeviceTargetGoneError(GONE.device);
  const state = stateOf(description, ref.part, ref.state);
  if (state) return state;
  throw new DeviceTargetGoneError(partOf(description, ref.part) ? GONE.state : GONE.part, description.name);
}
