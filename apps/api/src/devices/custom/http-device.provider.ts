import { HTTP_DEVICE_PROVIDER } from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceProvider,
  type DeviceReading,
  type DeviceReadRequest,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { EncryptionService } from '../../encryption/encryption.service';
import { GONE } from '../errors';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { HttpDeviceActionsService } from './actions/http-device-actions.service';
import { CustomDeviceRegistration } from './custom-device-registration';
import type { HttpDeviceRecord } from './http-device-store.port';
import { HttpDeviceService } from './http-device.service';
import { httpCall } from './http/http-call';
import { fetchText } from './http/http-exchange';
import { HttpPollsService } from './http/http-polls.service';
import { httpDescriptionOf } from './model/http-description';
import { CustomDeviceRefusal } from './model/refusal';
import { readingOf } from './model/state-value';
import { CustomDeviceObservation } from './observation/custom-device-observation';
import { HttpSource } from './observation/http-source';

/** The HTTP devices under the key `http`. */
@Injectable()
export class HttpDeviceProvider implements DeviceProvider, OnModuleInit, OnModuleDestroy {
  /** What the Devices page shows as the name of the provider. */
  readonly name = 'HTTP device';
  private readonly registration: CustomDeviceRegistration<HttpDeviceRecord>;

  constructor(
    registry: DeviceProviderRegistry,
    private readonly httpDevices: HttpDeviceService,
    private readonly actions: HttpDeviceActionsService,
    private readonly polls: HttpPollsService,
    private readonly encryption: EncryptionService,
  ) {
    this.registration = new CustomDeviceRegistration<HttpDeviceRecord>({
      key: HTTP_DEVICE_PROVIDER,
      provider: this,
      registry,
      devices: httpDevices,
      describe: httpDescriptionOf,
      observationOf: (deviceId, observer) => this.observationOf(deviceId, observer),
    });
  }

  onModuleInit(): void {
    this.registration.start();
  }

  onModuleDestroy(): void {
    this.registration.stop();
  }

  list(): Promise<readonly DeviceDescription[]> {
    return this.registration.list();
  }

  describe(deviceId: string): Promise<DeviceDescription | null> {
    return this.registration.describe(deviceId);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    return this.registration.observe(deviceId, observer);
  }

  async read({ deviceId, part, state: key, timeoutMs }: DeviceReadRequest): Promise<DeviceReading> {
    const definition = (await this.httpDevices.record(deviceId))?.definition;
    const state = part === MAIN_DEVICE_PART && definition?.states.find((candidate) => candidate.key === key);
    if (!definition || !state) return unavailableReading('not_reported');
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
    const definition = (await this.httpDevices.record(request.deviceId))?.definition;
    if (!definition) return { outcome: 'refused', reason: GONE.device };
    if (request.part !== MAIN_DEVICE_PART) return { outcome: 'refused', reason: GONE.part };
    const action = definition.actions.find(({ key }) => key === request.action);
    if (!action) return { outcome: 'refused', reason: GONE.action };
    const result = await this.actions.run({
      definition,
      action,
      given: request.arguments,
      keptSecrets: request.origin === 'test',
    });
    // What an error page says is no result: a flow that goes on must not take it for the device's answer.
    return result.outcome === 'rejected' ? { outcome: result.outcome, reason: result.reason } : result;
  }

  private observationOf(deviceId: string, observer: DeviceObserver): CustomDeviceObservation<HttpDeviceRecord> {
    return new CustomDeviceObservation<HttpDeviceRecord>(deviceId, observer, {
      find: (id) => this.httpDevices.record(id),
      hear: ({ definition }, listener) =>
        new HttpSource(definition, this.polls, (state) => httpCall(definition, state.source, this.decrypt), listener),
      describe: httpDescriptionOf,
    });
  }

  private readonly decrypt = (value: string): string => this.encryption.decryptIfEncrypted(value) ?? '';
}
