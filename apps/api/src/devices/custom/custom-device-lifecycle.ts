// What HTTP devices and MQTT devices have in common as an administrator manages them: stored, changed and deleted with a
// check, and told to whoever listens. Each kind (`http-device.service.ts`, `mqtt-device.service.ts`) builds one
// `CustomDeviceLifecycle` with its own store and says what makes its definition usable.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import type { AuditActor } from '../../audit/recorder/audit-event';
import type { CustomDeviceAuditService, SavedDevice } from './custom-device-audit.service';
import type { DeviceStore, StoredDevice } from './device-store.port';
import type { DefinitionIssue } from './model/definition-issue';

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

export interface SealedDefinition<Definition> {
  definition: Definition;
  issues: DefinitionIssue[];
  missing: DefinitionIssue[];
  /** The places of secrets that come from the stored device. */
  kept: Set<string>;
}

/** Where a place of `given` is for whoever asked. */
export type PlaceOf = (path: DefinitionIssue['path']) => DefinitionIssue['path'];

/** What is said at a field the kind does not have (a field of the other kind, say). */
export type NoSuchField = Omit<DefinitionIssue, 'path'>;

/**
 * The definition as the schema of its kind takes it; throws the answer to the request when it does not. A field the
 * kind does not have is told at that field, not at the object holding it.
 */
export function parsedDefinition<Schema extends z.ZodType>(
  schema: Schema,
  given: unknown,
  placeOf: PlaceOf,
  others: readonly DefinitionIssue[],
  noSuchField: NoSuchField,
): z.output<Schema> {
  const parsed = schema.safeParse(given);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.flatMap((issue): DefinitionIssue[] => {
    const path = issue.path as DefinitionIssue['path'];
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ ...noSuchField, path: placeOf([...path, key]) }));
    }
    return [{ path: placeOf(path), message: issue.message }];
  });
  throw invalidDefinition([...others, ...issues]);
}

export const placed = (placeOf: PlaceOf, issues: readonly DefinitionIssue[]): DefinitionIssue[] =>
  issues.map(({ path, ...texts }) => ({ ...texts, path: placeOf(path) }));

const notFound = () => new NotFoundException('There is no such device.');

/** What a kind of device brings to its lifecycle. */
export interface DeviceKind<Definition, Dto> {
  /** The key of the provider of its devices. */
  key: CustomDeviceProviderKey;
  store: DeviceStore<Definition>;
  audit: CustomDeviceAuditService;
  /** The device as the API answers it, without secrets. */
  answered(record: StoredDevice<Definition>): Dto;
  /** How many of each part a definition has. */
  partsOf(definition: Definition): SavedDevice['parts'];
  /** A definition ready to be used, what is wrong with it, and the secrets that are missing. Throws when it is none. */
  sealed(
    given: unknown,
    before: StoredDevice<Definition> | null,
    placeOf: PlaceOf | undefined,
    others: readonly DefinitionIssue[],
  ): Promise<SealedDefinition<Definition>>;
}

/** Lists, saves and deletes the devices of one kind, audits what changed and tells whoever listens. */
export class CustomDeviceLifecycle<Definition, Dto> {
  private readonly listeners = new Set<(id: string) => void>();

  constructor(private readonly kind: DeviceKind<Definition, Dto>) {}

  /** Tells the ID of every device that was created, changed or deleted. */
  onChange(listener: (id: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  records(): Promise<StoredDevice<Definition>[]> {
    return this.kind.store.list();
  }

  record(id: string): Promise<StoredDevice<Definition> | null> {
    return this.kind.store.find(id);
  }

  async list(): Promise<Dto[]> {
    return (await this.records()).map((record) => this.kind.answered(record));
  }

  async get(id: string): Promise<Dto> {
    const record = await this.kind.store.find(id);
    if (!record) throw notFound();
    return this.kind.answered(record);
  }

  async create(name: string, given: unknown, actor: AuditActor): Promise<Dto> {
    const definition = await this.checked(name, given, null);
    const record = await this.kind.store.create(randomUUID(), { name, definition });
    this.changed(record.id);
    await this.saved('created', record, actor);
    return this.kind.answered(record);
  }

  async update(id: string, name: string, given: unknown, actor: AuditActor): Promise<Dto> {
    const before = await this.kind.store.find(id);
    if (!before) throw notFound();
    const record = await this.kind.store.update(id, { name, definition: await this.checked(name, given, before) });
    if (!record) throw notFound();
    this.changed(id);
    await this.saved('updated', record, actor);
    return this.kind.answered(record);
  }

  /** Only the name; the definition stays as it is, secrets included. */
  async rename(id: string, name: string, actor: AuditActor): Promise<void> {
    const before = await this.kind.store.find(id);
    if (!before) throw notFound();
    const record = await this.kind.store.update(id, { name, definition: before.definition });
    if (!record) throw notFound();
    this.changed(id);
    await this.saved('updated', record, actor);
  }

  /** Changes something about a device that is not in its definition: nobody who watches it has to look again. */
  async noted(id: string, change: () => Promise<void>, actor: AuditActor): Promise<void> {
    const record = await this.kind.store.find(id);
    if (!record) throw notFound();
    await change();
    await this.saved('updated', record, actor);
  }

  /** Through the device pages (`DELETE /devices/:provider/:deviceId`), which found the device under its own kind. */
  async remove(id: string, actor: AuditActor): Promise<void> {
    const record = await this.kind.store.find(id);
    if (!record || !(await this.kind.store.delete(id))) throw notFound();
    this.changed(id);
    await this.saved('deleted', record, actor);
  }

  /**
   * A definition as it would be stored. `before`: the device whose stored secrets stand in for those sent as null.
   * Throws the answer to the request when it cannot be used.
   */
  private async checked(name: string, given: unknown, before: StoredDevice<Definition> | null): Promise<Definition> {
    // Told together with the rest, so nobody has to save again to learn what else is wrong.
    const unnamed: DefinitionIssue[] = name === '' ? [{ path: ['name'], message: 'Enter a name.' }] : [];
    const { definition, issues, missing } = await this.kind.sealed(given, before, undefined, unnamed);
    if (issues.length + missing.length > 0) throw invalidDefinition([...issues, ...missing]);
    return definition;
  }

  private saved(
    what: 'created' | 'updated' | 'deleted',
    { id, name, definition }: StoredDevice<Definition>,
    actor: AuditActor,
  ) {
    const parts = this.kind.partsOf(definition);
    return this.kind.audit.saved(what, { id, kind: this.kind.key, name, parts }, actor);
  }

  private changed(id: string): void {
    for (const listener of [...this.listeners]) listener(id);
  }
}
