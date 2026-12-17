// Offers the devices administrators define to flows and pages, like a plugin offers its own: one provider for the HTTP
// devices and one for the MQTT devices.
import type { CustomDeviceKind, CustomDeviceRecord } from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceProvider,
  type DeviceProviderRegistration,
  type DeviceReading,
  type DeviceReadRequest,
} from '@attraccess/plugins-backend-sdk';
import { Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { SYSTEM_AUDIT_ACTOR } from '../../audit/recorder/audit-event';
import { EncryptionService } from '../../encryption/encryption.service';
import { GONE } from '../errors';
import { checkedDescription } from '../model/description-check';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { CustomDeviceActionsService } from './actions/custom-device-actions.service';
import { CustomDeviceService } from './custom-device.service';
import { httpCall } from './http/http-call';
import { fetchText } from './http/http-exchange';
import { HttpPollsService } from './http/http-polls.service';
import { descriptionOf, UNKNOWN } from './model/description';
import { CustomDeviceRefusal } from './model/refusal';
import { readingOf } from './model/state-value';
import { MqttTopicsService } from './mqtt/mqtt-topics.service';
import { CustomDeviceObservation } from './observation/custom-device-observation';

const refused = (reason: string): DeviceActionResult => ({ outcome: 'refused', reason });

/** The devices of the given kinds, under one provider key. The two kinds have a provider each (`HttpDeviceProvider`). */
export class CustomDeviceProvider implements DeviceProvider, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CustomDeviceProvider.name);
  private readonly observations = new Map<string, Set<CustomDeviceObservation>>();
  private registration: DeviceProviderRegistration | null = null;
  private stopListening: () => void = () => undefined;

  constructor(
    readonly name: string,
    private readonly key: string,
    private readonly kinds: readonly CustomDeviceKind[],
    private readonly registry: DeviceProviderRegistry,
    private readonly devices: CustomDeviceService,
    private readonly actions: CustomDeviceActionsService,
    private readonly topics: MqttTopicsService,
    private readonly polls: HttpPollsService,
    private readonly encryption: EncryptionService,
  ) {}

  onModuleInit(): void {
    this.stopListening = this.devices.onChange((id) => {
      for (const observation of this.observations.get(id) ?? []) void observation.load();
      this.registration?.changed();
    });
    this.registration = this.registry.register(this.key, this);
    this.registration.setReady(true);
  }

  onModuleDestroy(): void {
    this.stopListening();
    this.registration?.unregister();
    this.registration = null;
  }

  async list(): Promise<readonly DeviceDescription[]> {
    // One record that cannot be described (a stored definition the code no longer understands) must not make the
    // provider unavailable for every other device: it is left out of the list, and said in the log.
    return (await this.devices.records()).filter(this.isMine).flatMap((record) => {
      try {
        return [checkedDescription(this.descriptionOf(record))];
      } catch (error) {
        this.logger.error(`The ${this.key} device ${record.id} cannot be described and is left out: ${String(error)}`);
        return [];
      }
    });
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const record = await this.mine(deviceId);
    return record && this.descriptionOf(record);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const observation = new CustomDeviceObservation(deviceId, observer, {
      find: (id) => this.mine(id),
      topics: this.topics,
      polls: this.polls,
      decrypt: this.decrypt,
    });
    const own = this.observations.get(deviceId) ?? new Set();
    this.observations.set(deviceId, own.add(observation));
    return {
      release: () => {
        observation.release();
        own.delete(observation);
        if (own.size === 0 && this.observations.get(deviceId) === own) this.observations.delete(deviceId);
      },
      focus: (states, options) => observation.focus(states, options),
      kept: () => observation.kept(),
    };
  }

  async read({ deviceId, part, state: key, timeoutMs }: DeviceReadRequest): Promise<DeviceReading> {
    const definition = (await this.mine(deviceId))?.definition;
    const state = part === MAIN_DEVICE_PART && definition?.states.find((candidate) => candidate.key === key);
    if (!definition || !state || state.source.kind !== 'http') return unavailableReading('not_reported');
    try {
      const answer = await fetchText(httpCall(definition, state.source, this.decrypt), timeoutMs);
      if ('reason' in answer) return unavailableReading(answer.reason, null, { unit: state.unit });
      return readingOf(state, answer.text, { observedAt: new Date().toISOString() });
    } catch (error) {
      if (error instanceof CustomDeviceRefusal) return unavailableReading(error.reason, null, { unit: state.unit });
      throw error;
    }
  }

  async execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    const definition = (await this.mine(request.deviceId))?.definition;
    if (!definition) return refused(GONE.device);
    if (request.part !== MAIN_DEVICE_PART) return refused(GONE.part);
    const action = definition.actions.find(({ key }) => key === request.action);
    if (!action) return refused(GONE.action);
    const result = await this.actions.run({
      definition,
      action,
      given: request.arguments,
      keptSecrets: request.origin === 'test',
    });
    // What an error page says is no result: a flow that goes on must not take it for the device's answer.
    return result.outcome === 'rejected' ? { outcome: result.outcome, reason: result.reason } : result;
  }

  async remove(deviceId: string): Promise<void> {
    await this.devices.remove(deviceId, SYSTEM_AUDIT_ACTOR);
  }

  async rename(deviceId: string, name: string): Promise<void> {
    await this.devices.rename(deviceId, name, SYSTEM_AUDIT_ACTOR);
  }

  private readonly isMine = ({ kind }: CustomDeviceRecord): boolean => this.kinds.includes(kind);

  /** Another kind of device is none of this provider's. */
  private async mine(deviceId: string): Promise<CustomDeviceRecord | null> {
    const record = await this.devices.record(deviceId);
    return record && this.isMine(record) ? record : null;
  }

  private readonly decrypt = (value: string): string => this.encryption.decryptIfEncrypted(value) ?? '';

  private descriptionOf(record: CustomDeviceRecord): DeviceDescription {
    const [observation] = this.observations.get(record.id) ?? [];
    return descriptionOf(record, observation?.health ?? UNKNOWN);
  }
}
