// The HTTP and MQTT devices administrators define: checked and encrypted on the way in, without secrets on the way out.
import {
  CustomDeviceDefinitionSchema,
  type CustomDeviceDefinition,
  type CustomDeviceKind,
  type CustomDeviceRecord,
  type MqttServerRecord,
} from '@attraccess/application-models';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuditActor } from '../../audit/recorder/audit-event';
import { EncryptionService } from '../../encryption/encryption.service';
import { MqttServerUpdateChecks } from '../../mqtt/mqtt-server-update-checks';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { CUSTOM_DEVICE_STORE, type CustomDeviceStore } from './custom-device-store.port';
import { CustomDeviceAuditService } from './custom-device-audit.service';
import type { CustomDeviceDto, SaveCustomDeviceDto } from './dto/custom-device.dto';
import { checkDefinition } from './model/definition-check';
import { sealSecrets, withoutSecrets, type DefinitionIssue } from './model/secrets';

/** The answer to a definition that cannot be used: every place that has to change. */
export function invalidDefinition(issues: readonly DefinitionIssue[]): BadRequestException {
  const listed = issues.map(({ path, ...texts }) => ({ path: path.join('.'), ...texts }));
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'CUSTOM_DEVICE_INVALID',
    message: listed.map(({ path, message }) => (path === '' ? message : `${path}: ${message}`)),
    issues: listed,
  });
}

export interface SealedDefinition {
  definition: CustomDeviceDefinition;
  issues: DefinitionIssue[];
  missing: DefinitionIssue[];
  /** The places of secrets that come from the stored device. */
  kept: Set<string>;
}

const notFound = () => new NotFoundException('There is no such device.');

@Injectable()
export class CustomDeviceService implements OnModuleInit {
  private readonly listeners = new Set<(id: string) => void>();

  constructor(
    @Inject(CUSTOM_DEVICE_STORE) private readonly store: CustomDeviceStore,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    private readonly encryption: EncryptionService,
    private readonly serverChecks: MqttServerUpdateChecks,
    private readonly audit: CustomDeviceAuditService,
  ) {}

  onModuleInit(): void {
    this.serverChecks.registerRemoval((server) => this.assertUnused(server));
  }

  /** Tells the ID of every device that was created, changed or deleted. */
  onChange(listener: (id: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Every device, or only those of one kind. */
  async records(kind?: CustomDeviceKind): Promise<CustomDeviceRecord[]> {
    const all = await this.store.list();
    return kind === undefined ? all : all.filter((record) => record.kind === kind);
  }

  record(id: string): Promise<CustomDeviceRecord | null> {
    return this.store.find(id);
  }

  async list(kind: CustomDeviceKind): Promise<CustomDeviceDto[]> {
    return (await this.records(kind)).map(answered);
  }

  /** A device of another kind is no device here. */
  async get(kind: CustomDeviceKind, id: string): Promise<CustomDeviceDto> {
    const record = await this.store.find(id);
    if (record?.kind !== kind) throw notFound();
    return answered(record);
  }

  async create(
    kind: CustomDeviceKind,
    { name, definition }: SaveCustomDeviceDto,
    actor: AuditActor,
  ): Promise<CustomDeviceDto> {
    const record = await this.store.create(randomUUID(), {
      kind,
      name,
      definition: await this.checked(kind, name, definition, null),
    });
    this.changed(record.id);
    await this.audit.saved('created', record, actor);
    return answered(record);
  }

  async update(
    kind: CustomDeviceKind,
    id: string,
    { name, definition }: SaveCustomDeviceDto,
    actor: AuditActor,
  ): Promise<CustomDeviceDto> {
    const before = await this.store.find(id);
    if (before?.kind !== kind) throw notFound();
    const record = await this.store.update(id, {
      kind,
      name,
      definition: await this.checked(kind, name, definition, before),
    });
    if (!record) throw notFound();
    this.changed(id);
    await this.audit.saved('updated', record, actor);
    return answered(record);
  }

  /** Only the name; the definition stays as it is, secrets included. */
  async rename(id: string, name: string, actor: AuditActor): Promise<void> {
    const before = await this.store.find(id);
    if (!before) throw notFound();
    const record = await this.store.update(id, { kind: before.kind, name, definition: before.definition });
    if (!record) throw notFound();
    this.changed(id);
    await this.audit.saved('updated', record, actor);
  }

  /** `kind`: only a device of this kind is meant. */
  async remove(id: string, actor: AuditActor, kind?: CustomDeviceKind): Promise<void> {
    const record = await this.store.find(id);
    if (!record || (kind !== undefined && record.kind !== kind) || !(await this.store.delete(id))) throw notFound();
    this.changed(id);
    await this.audit.saved('deleted', record, actor);
  }

  /**
   * A definition as it would be stored. `before`: the device whose stored secrets stand in for those sent as null.
   * Throws the answer to the request when it cannot be used.
   */
  private async checked(
    kind: CustomDeviceKind,
    name: string,
    given: unknown,
    before: CustomDeviceRecord | null,
  ): Promise<CustomDeviceDefinition> {
    // Told together with the rest, so nobody has to save again to learn what else is wrong.
    const unnamed: DefinitionIssue[] = name === '' ? [{ path: ['name'], message: 'Enter a name.' }] : [];
    const { definition, issues, missing } = await this.sealed(kind, given, before, undefined, unnamed);
    if (issues.length + missing.length > 0) throw invalidDefinition([...issues, ...missing]);
    return definition;
  }

  /** A definition ready to be used, what is wrong with it, and the secrets that are missing. Throws when it is none. */
  async sealed(
    kind: CustomDeviceKind,
    given: unknown,
    before: CustomDeviceRecord | null,
    /** Where a place of `given` is for whoever asked. */
    placeOf: (path: DefinitionIssue['path']) => DefinitionIssue['path'] = (path) => path,
    /** What is wrong besides the definition. */
    others: readonly DefinitionIssue[] = [],
  ): Promise<SealedDefinition> {
    const parsed = CustomDeviceDefinitionSchema.safeParse(given);
    const placed = (issues: readonly DefinitionIssue[]) =>
      issues.map(({ path, message }) => ({ path: placeOf(path), message }));
    if (!parsed.success) throw invalidDefinition([...others, ...placed(parsed.error.issues as DefinitionIssue[])]);
    const encrypt = (value: string) => this.encryption.encrypt(value);
    const { definition, issues: missing, kept } = sealSecrets(parsed.data, before?.definition ?? null, encrypt);
    const serverIds = parsed.data.connections.flatMap((it) => (it.kind === 'mqtt' ? [it.serverId] : []));
    const found = await this.servers.findExistingServerIds(serverIds);
    const issues = [...others, ...placed(checkDefinition(kind, definition, found))];
    return { definition, issues, missing: placed(missing), kept };
  }

  private async assertUnused({ id, name }: MqttServerRecord): Promise<void> {
    const devices = (await this.store.list())
      .filter(({ definition }) => definition.connections.some((it) => it.kind === 'mqtt' && it.serverId === id))
      .map((device) => ({ id: device.id, name: device.name }));
    if (devices.length === 0) return;
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'MQTT_SERVER_USED_BY_DEVICES',
      message: `The server "${name}" cannot be deleted: ${devices.map((device) => `"${device.name}"`).join(', ')} uses it. Change or delete these devices first.`,
      devices,
    });
  }

  private changed(id: string): void {
    for (const listener of [...this.listeners]) listener(id);
  }
}

const answered = ({ definition, ...record }: CustomDeviceRecord): CustomDeviceDto => ({
  ...record,
  ...withoutSecrets(definition),
});
