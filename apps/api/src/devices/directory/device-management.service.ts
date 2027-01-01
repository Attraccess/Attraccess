// What an administrator does with one device on its page: tries an action, asks for a value now, renames or deletes it.
import {
  HTTP_DEVICE_PROVIDER,
  isCustomDeviceProvider,
  type CustomDeviceProviderKey,
} from '@attraccess/application-models';
import type { DeviceAction, DeviceDescription, DeviceProvider, DeviceValue } from '@attraccess/plugins-backend-sdk';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { auditedLine } from '../audited-line';
import { DESIRED_STATE_STORE, type DesiredStateStore } from '../desired-state/desired-state-store.port';
import { HttpDeviceService } from '../custom/http-device.service';
import { MqttDeviceService } from '../custom/mqtt-device.service';
import { persistenceErrorCode } from '../../database/persistence-errors';
import { persistenceHttpException } from '../../exceptions/persistence-error.filter';
import { actionNeedsConfirmation } from '../errors';
import { DeviceControlService } from '../flow/device-control.service';
import { DeviceReadService } from '../flow/device-read.service';
import { argumentValues, InvalidArgumentError } from '../model/arguments';
import { partOf, stateOf } from '../model/device-model';
import type { DeviceRef } from '../model/node-config';
import { DevicePictureService } from '../pictures/device-picture.service';
import { DeviceProviderRegistry, DeviceProviderUnavailableError } from '../provider-registry.service';
import type { DeviceActionRunDto, DeviceStateReadDto, RunDeviceActionDto } from './device-management.dto';
import { DeviceLookupService } from './device-lookup.service';
import { DeviceViewService } from './device-view.service';

/**
 * The arguments of a test for the audit log: only those the action declares, and of a text only that it was given, so
 * a code typed into it never lands in the log.
 */
export function auditedArguments(action: DeviceAction, given: Readonly<Record<string, unknown>>): string {
  const told = (action.arguments ?? []).flatMap(({ key, type }) => {
    if (!Object.hasOwn(given, key)) return [];
    return [[key, type === 'text' ? '…' : given[key]] as const];
  });
  return auditedLine(JSON.stringify(Object.fromEntries(told)));
}

/** The arguments of a test as the action takes them. One that does not fit is a 400, and nothing is sent. */
export function checkedArguments(
  action: DeviceAction,
  given: Readonly<Record<string, unknown>>,
): Record<string, DeviceValue> {
  try {
    return argumentValues(action, given);
  } catch (error) {
    if (!(error instanceof InvalidArgumentError)) throw error;
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      code: 'DEVICE_ACTION_ARGUMENT_INVALID',
      message: error.text.en,
      argument: error.argument,
      text: error.text,
    });
  }
}

type ProviderPermission = keyof NonNullable<DeviceProvider['permissions']>;

@Injectable()
export class DeviceManagementService {
  private readonly logger = new Logger(DeviceManagementService.name);

  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly lookup: DeviceLookupService,
    private readonly control: DeviceControlService,
    private readonly reads: DeviceReadService,
    private readonly view: DeviceViewService,
    private readonly httpDevices: HttpDeviceService,
    private readonly mqttDevices: MqttDeviceService,
    private readonly pictures: DevicePictureService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(DESIRED_STATE_STORE)
    private readonly desiredStates: Pick<DesiredStateStore, 'forget'>,
  ) {}

  private async described(device: DeviceRef): Promise<DeviceDescription> {
    const { description, missing } = await this.lookup.find(device);
    if (description) return description;
    // `text`: the device page shows it in the user's language.
    if (missing === 'device_missing') {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'There is no such device.',
        text: { en: 'There is no such device.', de: 'Dieses Gerät gibt es nicht.' },
      });
    }
    throw new BadGatewayException({
      statusCode: 502,
      error: 'Bad Gateway',
      message: 'The devices of this provider cannot be reached now.',
      text: {
        en: 'The devices cannot be read at the moment.',
        de: 'Die Geräte können im Moment nicht gelesen werden.',
      },
    });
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
    // A refused argument is no attempt: nothing is sent, so nothing is written to the audit log.
    const values = checkedArguments(action, body.arguments);
    const startedAt = Date.now();
    const result = await this.control.execute(device, [body.part], body.action, values, {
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
        provider: auditedLine(device.provider),
        deviceId: auditedLine(device.deviceId),
        deviceName: auditedLine(description.name),
        partKey: auditedLine(body.part),
        actionName: auditedLine(action.name.en),
        arguments: auditedArguments(action, values),
        actionOutcome: result.outcome,
      },
    });
    return {
      outcome: result.outcome,
      reason: result.reason ?? null,
      reasonText: result.reasonText ?? null,
      durationMs: Date.now() - startedAt,
    };
  }

  /**
   * Asks the device itself for one state. The device stays observed as by its page, so the value it answers becomes
   * its last known one; nothing waits for the device's other values.
   */
  async readState(
    device: DeviceRef,
    part: string,
    state: string,
    held: ReadonlySet<string>,
  ): Promise<DeviceStateReadDto> {
    this.requirePermissions(device, 'read', held);
    const description = await this.described(device);
    if (!stateOf(description, part, state)) throw new NotFoundException('There is no such state.');
    this.view.keep([{ ...device, focus: 'all' }]);
    const { available, value, unit, observedAt, freshness, quality, reason, lastKnown } =
      await this.reads.readDescribed(device, { part, state }, description);
    return { part, state, reading: { available, value, unit, observedAt, freshness, quality, reason, lastKnown } };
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
    await this.record('device.renamed', device, name, actor, { previousName: auditedLine(description.name) });
  }

  async remove(device: DeviceRef, actor: AuditActor, held: ReadonlySet<string>): Promise<void> {
    this.requirePermissions(device, 'remove', held);
    const description = await this.described(device);
    if (!description.removable) throw new ConflictException('This device cannot be deleted here.');
    // HTTP and MQTT devices record their own deletion.
    if (isCustomDeviceProvider(device.provider)) {
      await this.customDevices(device.provider).remove(device.deviceId, actor);
    } else {
      await this.viaProvider(device, (provider) => provider.remove?.(device.deviceId));
      await this.record('device.deleted', device, description.name, actor, {});
    }
    // The device is gone either way; an upload that is left behind goes with the next run of
    // `DeviceUploadCleanupService`.
    await this.pictures
      .removeUpload({ provider: device.provider, deviceId: description.id })
      .catch((error) => this.logger.warn(`The picture of a deleted device was not deleted: ${error}`));
    await this.desiredStates
      .forget({ provider: device.provider, deviceId: description.id })
      .catch((error) => this.logger.warn(`The remembered states of a deleted device were not deleted: ${error}`));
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
      // Never the message of the database: it can quote the statement or its values.
      const databaseFailure = persistenceHttpException(error);
      if (databaseFailure) throw databaseFailure;
      const databaseCode = persistenceErrorCode(error);
      if (databaseCode) {
        this.logger.error(`The database refused a change to a device of "${key}" (${databaseCode})`);
        throw new BadGatewayException('The device could not be changed.');
      }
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
      details: {
        provider: auditedLine(provider),
        deviceId: auditedLine(deviceId),
        deviceName: auditedLine(name),
        ...more,
      },
    });
  }
}
