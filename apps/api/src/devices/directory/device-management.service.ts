// What an administrator does with one device on its page: tries an action, asks for a value now, renames or deletes it.
import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import type { DeviceDescription, DeviceProvider } from '@attraccess/plugins-backend-sdk';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { CustomDeviceService } from '../custom/custom-device.service';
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

@Injectable()
export class DeviceManagementService {
  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly lookup: DeviceLookupService,
    private readonly control: DeviceControlService,
    private readonly reads: DeviceReadService,
    private readonly view: DeviceViewService,
    private readonly custom: CustomDeviceService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private async described(device: DeviceRef): Promise<DeviceDescription> {
    const { description, missing } = await this.lookup.find(device);
    if (description) return description;
    if (missing === 'device_missing') throw new NotFoundException('There is no such device.');
    throw new BadGatewayException('The devices of this provider cannot be reached now.');
  }

  /** Runs one action once, as an administrator's test. A guarded action has to be confirmed. */
  async runAction(device: DeviceRef, body: RunDeviceActionDto, actor: AuditActor): Promise<DeviceActionRunDto> {
    const description = await this.described(device);
    const action = partOf(description, body.part)?.actions.find(({ key }) => key === body.action);
    if (!action) throw new NotFoundException('The device has no such action.');
    if (action.guard && body.confirmed !== true) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'DEVICE_ACTION_NEEDS_CONFIRMATION',
        message: action.guard.text.en,
        text: action.guard.text,
      });
    }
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
        arguments: line(JSON.stringify(body.arguments)),
        actionOutcome: result.outcome,
      },
    });
    return { outcome: result.outcome, reason: result.reason ?? null, durationMs: Date.now() - startedAt };
  }

  /** Asks the device itself for one state. */
  async readState(device: DeviceRef, part: string, state: string): Promise<DeviceStateReadDto> {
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

  /** The permissions the provider asks for on top of the one of the endpoint. */
  private requirePermissions(device: DeviceRef, what: 'remove' | 'rename', held: ReadonlySet<string>): void {
    if (device.provider === CUSTOM_DEVICE_PROVIDER) return;
    const required = this.registry.all().find(({ key }) => key === device.provider)?.provider.permissions?.[what] ?? [];
    if (required.some((permission) => !held.has(permission))) throw new ForbiddenException('Insufficient permissions');
  }

  async rename(device: DeviceRef, name: string, actor: AuditActor, held: ReadonlySet<string>): Promise<void> {
    this.requirePermissions(device, 'rename', held);
    const description = await this.described(device);
    if (!description.renamable) throw new ConflictException('This device cannot be renamed here.');
    if (device.provider === CUSTOM_DEVICE_PROVIDER) await this.custom.rename(device.deviceId, name, actor);
    else await this.viaProvider(device, (provider) => provider.rename?.(device.deviceId, name));
    await this.record('device.renamed', device, name, actor, { previousName: line(description.name) });
  }

  async remove(device: DeviceRef, actor: AuditActor, held: ReadonlySet<string>): Promise<void> {
    this.requirePermissions(device, 'remove', held);
    const description = await this.described(device);
    if (!description.removable) throw new ConflictException('This device cannot be deleted here.');
    // Self-defined devices record their own deletion.
    if (device.provider === CUSTOM_DEVICE_PROVIDER) return this.custom.remove(device.deviceId, actor);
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
      if (error instanceof ConflictException) throw error;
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
