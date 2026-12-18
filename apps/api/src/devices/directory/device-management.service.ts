// What an administrator does with one device on its page: tries an action, asks for a value now, renames or deletes it.
import {
  HTTP_DEVICE_PROVIDER,
  isCustomDeviceProvider,
  type CustomDeviceProviderKey,
} from '@attraccess/application-models';
import type { DeviceAction, DeviceDescription, DeviceProvider } from '@attraccess/plugins-backend-sdk';
import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { HttpDeviceService } from '../custom/http-device.service';
import { MqttDeviceService } from '../custom/mqtt-device.service';
import { actionNeedsConfirmation } from '../errors';
import { DeviceControlService } from '../flow/device-control.service';
import { DeviceReadService } from '../flow/device-read.service';
import { partOf } from '../model/device-model';
import type { DeviceRef } from '../model/node-config';
import { DeviceProviderRegistry, DeviceProviderUnavailableError } from '../provider-registry.service';
import type { DeviceActionRunDto, DeviceStateReadDto, RunDeviceActionDto } from './device-management.dto';
import { DeviceLookupService } from './device-lookup.service';
import { DeviceViewService } from './device-view.service';

/** The audit log takes one line of at most 256 characters. */
const line = (text: string): string => {
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/[\x00-\x1f]+/g, ' ');
  return plain.length <= 256 ? plain : `${plain.slice(0, 253)}...`;
};

/**
 * The arguments of a test for the audit log: only those the action declares, and of a text only that it was given, so
 * a code typed into it never lands in the log.
 */
export function auditedArguments(action: DeviceAction, given: Record<string, unknown>): string {
  const told = (action.arguments ?? []).flatMap(({ key, type }) => {
    if (!Object.hasOwn(given, key)) return [];
    return [[key, type === 'text' ? '…' : given[key]] as const];
  });
  return line(JSON.stringify(Object.fromEntries(told)));
}

type ProviderPermission = keyof NonNullable<DeviceProvider['permissions']>;

@Injectable()
export class DeviceManagementService {
  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly lookup: DeviceLookupService,
    private readonly control: DeviceControlService,
    private readonly reads: DeviceReadService,
    private readonly view: DeviceViewService,
    private readonly httpDevices: HttpDeviceService,
    private readonly mqttDevices: MqttDeviceService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private async described(device: DeviceRef): Promise<DeviceDescription> {
    const { description, missing } = await this.lookup.find(device);
    if (description) return description;
    if (missing === 'device_missing') throw new NotFoundException('There is no such device.');
    throw new BadGatewayException('The devices of this provider cannot be reached now.');
  }

  /** Runs one action once, as an administrator's test. A guarded action has to be confirmed. */
  async runAction(
    device: DeviceRef,
    body: RunDeviceActionDto,
    actor: AuditActor,
    held: ReadonlySet<string>,
  ): Promise<DeviceActionRunDto> {
    this.requirePermissions(device, 'execute', held);
    const description = await this.described(device);
    const action = partOf(description, body.part)?.actions.find(({ key }) => key === body.action);
    if (!action) throw new NotFoundException('The device has no such action.');
    if (action.guard && body.confirmed !== true) throw actionNeedsConfirmation(action.guard);
    const startedAt = Date.now();
    const result = await this.control.execute(device, [body.part], body.action, body.arguments, {
      origin: 'test',
      correlationId: null,
      flow: null,
    });
    await this.audit.record({
      domain: 'administration',
      action: 'device.action_tested',
      actor,
      subject: { type: 'device', id: auditSubjectKeyId(`${device.provider}/${device.deviceId}`) },
      outcome: result.outcome === 'confirmed' || result.outcome === 'sent' ? 'succeeded' : 'failed',
      details: {
        provider: line(device.provider),
        deviceId: line(device.deviceId),
        deviceName: line(description.name),
        partKey: line(body.part),
        actionName: line(action.name.en),
        arguments: auditedArguments(action, body.arguments),
        actionOutcome: result.outcome,
      },
    });
    return { outcome: result.outcome, reason: result.reason ?? null, durationMs: Date.now() - startedAt };
  }

  /** Asks the device itself for one state. */
  async readState(
    device: DeviceRef,
    part: string,
    state: string,
    held: ReadonlySet<string>,
  ): Promise<DeviceStateReadDto> {
    this.requirePermissions(device, 'read', held);
    await this.described(device);
    await this.view.look([{ ...device, focus: [{ part, state }] }]);
    try {
      const result = await this.reads.read({ ...device, part, state, readFrom: 'device' });
      const { available, value, unit, observedAt, freshness, quality, reason, lastKnown } = result;
      return { part, state, reading: { available, value, unit, observedAt, freshness, quality, reason, lastKnown } };
    } catch (error) {
      throw new NotFoundException(error instanceof Error ? error.message : 'There is no such state.');
    }
  }

  /** The devices an administrator defined, of the kind whose provider it is. */
  private customDevices(provider: CustomDeviceProviderKey): HttpDeviceService | MqttDeviceService {
    return provider === HTTP_DEVICE_PROVIDER ? this.httpDevices : this.mqttDevices;
  }

  /** The permissions the provider asks for on top of the one of the endpoint. */
  private requirePermissions(device: DeviceRef, what: ProviderPermission, held: ReadonlySet<string>): void {
    if (isCustomDeviceProvider(device.provider)) return;
    const required = this.registry.all().find(({ key }) => key === device.provider)?.provider.permissions?.[what] ?? [];
    if (required.some((permission) => !held.has(permission))) throw new ForbiddenException('Insufficient permissions');
  }

  async rename(device: DeviceRef, name: string, actor: AuditActor, held: ReadonlySet<string>): Promise<void> {
    this.requirePermissions(device, 'rename', held);
    const description = await this.described(device);
    if (!description.renamable) throw new ConflictException('This device cannot be renamed here.');
    if (isCustomDeviceProvider(device.provider))
      await this.customDevices(device.provider).rename(device.deviceId, name, actor);
    else await this.viaProvider(device, (provider) => provider.rename?.(device.deviceId, name));
    await this.record('device.renamed', device, name, actor, { previousName: line(description.name) });
  }

  async remove(device: DeviceRef, actor: AuditActor, held: ReadonlySet<string>): Promise<void> {
    this.requirePermissions(device, 'remove', held);
    const description = await this.described(device);
    if (!description.removable) throw new ConflictException('This device cannot be deleted here.');
    // HTTP and MQTT devices record their own deletion.
    if (isCustomDeviceProvider(device.provider)) {
      return this.customDevices(device.provider).remove(device.deviceId, actor);
    }
    await this.viaProvider(device, (provider) => provider.remove?.(device.deviceId));
    await this.record('device.deleted', device, description.name, actor, {});
  }

  private async viaProvider(
    { provider: key }: DeviceRef,
    run: (provider: DeviceProvider) => Promise<void> | undefined,
  ): Promise<void> {
    try {
      const work = run(this.registry.require(key).provider);
      if (!work) throw new ConflictException('This provider cannot do that.');
      await work;
    } catch (error) {
      // What the provider answers itself, such as a name it does not take (400), stays its answer.
      if (error instanceof HttpException) throw error;
      if (error instanceof DeviceProviderUnavailableError) throw new BadGatewayException(error.message);
      throw new BadGatewayException(error instanceof Error ? error.message : String(error));
    }
  }

  private record(
    action: 'device.renamed' | 'device.deleted',
    { provider, deviceId }: DeviceRef,
    name: string,
    actor: AuditActor,
    more: Record<string, string>,
  ) {
    return this.audit.record({
      domain: 'administration',
      action,
      actor,
      subject: { type: 'device', id: auditSubjectKeyId(`${provider}/${deviceId}`) },
      details: { provider: line(provider), deviceId: line(deviceId), deviceName: line(name), ...more },
    });
  }
}
