// What HTTP devices and MQTT devices have in common as an administrator manages them: stored, changed and deleted with a
// check, and told to whoever listens. Each kind (`http-device.service.ts`, `mqtt-device.service.ts`) says what makes its
// definition usable.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import type { AuditActor } from '../../audit/recorder/audit-event';
import { CustomDeviceAuditService, type SavedDevice } from './custom-device-audit.service';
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

/** The definition as the schema of its kind takes it; throws the answer to the request when it does not. */
export function parsedDefinition<Schema extends z.ZodType>(
  schema: Schema,
  given: unknown,
  placeOf: PlaceOf,
  others: readonly DefinitionIssue[],
): z.output<Schema> {
  const parsed = schema.safeParse(given);
  if (parsed.success) return parsed.data;
  const issues = (parsed.error.issues as DefinitionIssue[]).map(({ path, message }) => ({
    path: placeOf(path),
    message,
  }));
  throw invalidDefinition([...others, ...issues]);
}

export const placed = (placeOf: PlaceOf, issues: readonly DefinitionIssue[]): DefinitionIssue[] =>
  issues.map(({ path, message }) => ({ path: placeOf(path), message }));

const notFound = () => new NotFoundException('There is no such device.');

// inheritance: HTTP and MQTT devices share one lifecycle (saving, listing, auditing); the generic base keeps their data models apart, as the kinds differ only in their definition type.
export abstract class CustomDeviceServiceBase<Definition, Stored extends StoredDevice<Definition>, Dto> {
  private readonly listeners = new Set<(id: string) => void>();

  protected constructor(
    /** The key of the provider of its devices. */
    readonly kind: CustomDeviceProviderKey,
    protected readonly store: DeviceStore<Definition, Stored>,
    private readonly audit: CustomDeviceAuditService,
  ) {}

  /** The device as the API answers it, without secrets. */
  protected abstract answered(record: Stored): Dto;

  /** How many of each part a definition has. */
  protected abstract partsOf(definition: Definition): SavedDevice['parts'];

  /** A definition ready to be used, what is wrong with it, and the secrets that are missing. Throws when it is none. */
  abstract sealed(
    given: unknown,
    before: Stored | null,
    placeOf?: PlaceOf,
    others?: readonly DefinitionIssue[],
  ): Promise<SealedDefinition<Definition>>;

  /** Tells the ID of every device that was created, changed or deleted. */
  onChange(listener: (id: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  records(): Promise<Stored[]> {
    return this.store.list();
  }

  record(id: string): Promise<Stored | null> {
    return this.store.find(id);
  }

  async list(): Promise<Dto[]> {
    return (await this.records()).map((record) => this.answered(record));
  }

  async get(id: string): Promise<Dto> {
    const record = await this.store.find(id);
    if (!record) throw notFound();
    return this.answered(record);
  }

  async create(name: string, given: unknown, actor: AuditActor): Promise<Dto> {
    const record = await this.store.create(randomUUID(), { name, definition: await this.checked(name, given, null) });
    this.changed(record.id);
    await this.saved('created', record, actor);
    return this.answered(record);
  }

  async update(id: string, name: string, given: unknown, actor: AuditActor): Promise<Dto> {
    const before = await this.store.find(id);
    if (!before) throw notFound();
    const record = await this.store.update(id, { name, definition: await this.checked(name, given, before) });
    if (!record) throw notFound();
    this.changed(id);
    await this.saved('updated', record, actor);
    return this.answered(record);
  }

  /** Only the name; the definition stays as it is, secrets included. */
  async rename(id: string, name: string, actor: AuditActor): Promise<void> {
    const before = await this.store.find(id);
    if (!before) throw notFound();
    const record = await this.store.update(id, { name, definition: before.definition });
    if (!record) throw notFound();
    this.changed(id);
    await this.saved('updated', record, actor);
  }

  /** Through the device pages (`DELETE /devices/:provider/:deviceId`), which found the device under its own kind. */
  async remove(id: string, actor: AuditActor): Promise<void> {
    const record = await this.store.find(id);
    if (!record || !(await this.store.delete(id))) throw notFound();
    this.changed(id);
    await this.saved('deleted', record, actor);
  }

  /**
   * A definition as it would be stored. `before`: the device whose stored secrets stand in for those sent as null.
   * Throws the answer to the request when it cannot be used.
   */
  private async checked(name: string, given: unknown, before: Stored | null): Promise<Definition> {
    // Told together with the rest, so nobody has to save again to learn what else is wrong.
    const unnamed: DefinitionIssue[] = name === '' ? [{ path: ['name'], message: 'Enter a name.' }] : [];
    const { definition, issues, missing } = await this.sealed(given, before, undefined, unnamed);
    if (issues.length + missing.length > 0) throw invalidDefinition([...issues, ...missing]);
    return definition;
  }

  private saved(what: 'created' | 'updated' | 'deleted', { id, name, definition }: Stored, actor: AuditActor) {
    return this.audit.saved(what, { id, kind: this.kind, name, parts: this.partsOf(definition) }, actor);
  }

  private changed(id: string): void {
    for (const listener of [...this.listeners]) listener(id);
  }
}
