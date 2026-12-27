// Adding, testing, changing and deleting printers. Credentials are stored encrypted and never handed back.
import { Inject, Injectable } from '@nestjs/common';
import { PluginStorageUniqueViolation, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { isIPv6 } from 'node:net';
import { PrinterAudit, type PrinterActor } from '../audit';
import { PLUGIN_CONTEXT } from '../constants';
import type { DriverConfig, FoundPrinter, PrinterDriver, TestResult } from '../drivers/contract';
import { DRIVERS, driverById } from '../drivers/registry';
import { PrinterFiles } from '../files/file.service';
import { atomically } from '../slicer/atomically';
import { SlicingData } from '../slicer/data.service';
import { NO_SESSION_ACTIONS, type NoSessionAction, type PrinterRow } from '../storage';
import { PrinterConnections } from './connections.service';
import { connectionError, PrinterInputError } from './input-error';
import { PrinterHealth } from './health.service';
import { PrinterStore } from './store';

export interface PrinterInput {
  driver?: string;
  name?: string;
  host?: string;
  port?: number | null;
  serial?: string;
  username?: string;
  accessCode?: string;
  apiKey?: string;
  password?: string;
  /** The certificate an administrator accepts (from the test result). */
  certificate?: string | null;
}

export interface PrinterSettingsInput {
  resourceId?: number | null;
  membersControl?: boolean;
  membersUpload?: boolean;
  membersCamera?: boolean;
  noSessionAction?: string;
  blockOnError?: boolean;
  blockOnOffline?: boolean;
}

const HOST_NAME = /^(?:[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,62})?\.)*[A-Za-z0-9_-]{1,63}\.?$/;

const text = (value: unknown, max = 255): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Host names, IPv4 and IPv6 addresses without scheme, port or path. */
export function hostOf(value: unknown): string {
  const host = text(value).replace(/^\[|\]$/g, '');
  if (!HOST_NAME.test(host) && !isIPv6(host)) throw new PrinterInputError('host');
  return host;
}

/** Another host or port than the stored one: something else may answer there. */
const isElsewhere = (stored: PrinterRow, input: PrinterInput): boolean =>
  (input.host !== undefined && hostOf(input.host) !== stored.host) ||
  (input.port !== undefined && input.port !== stored.port);

/** `driver:host:port`, with the port the driver takes when none is entered. */
const addressKey = (driver: PrinterDriver, host: string, port: number | null): string =>
  `${driver.id}:${host.toLowerCase()}:${port ?? driver.defaultPort ?? ''}`;

@Injectable()
export class PrinterAdmin {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterHealth) private readonly health: PrinterHealth,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
    @Inject(SlicingData) private readonly slicing: SlicingData,
  ) {}

  private driverOf(id: string | undefined): PrinterDriver {
    const driver = driverById(id ?? '');
    if (!driver) throw new PrinterInputError('brand');
    return driver;
  }

  private withoutSecrets(stored: PrinterRow): PrinterRow {
    return { ...stored, secrets: this.store.encryptSecrets({}) };
  }

  /** What is new in `input`; blank secrets keep the stored one. */
  private configOf(driver: PrinterDriver, input: PrinterInput, stored?: PrinterRow): DriverConfig {
    const host = input.host === undefined && stored ? stored.host : hostOf(input.host);
    const port = input.port === undefined ? (stored?.port ?? null) : input.port;
    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new PrinterInputError('port');
    const options = { ...((stored?.options ?? {}) as Record<string, string>) };
    const secrets = stored ? this.store.secretsOf(stored) : {};
    for (const { key, secret } of driver.setup) {
      const value = key === 'host' || key === 'port' ? undefined : input[key as keyof PrinterInput];
      if (typeof value !== 'string') continue;
      if (!secret) options[key] = text(value);
      // As typed: a password may begin or end with a space.
      else if (value.trim()) secrets[key] = value.slice(0, 500);
    }
    for (const field of driver.setup.filter((item) => item.required)) {
      const value = field.key === 'host' ? host : (options[field.key] ?? secrets[field.key]);
      if (!value) throw new PrinterInputError('required', { field: field.label });
    }
    // A pinned certificate belongs to the address it was seen at. At a new one, where the credentials are entered
    // again, the certificate seen by the test is remembered.
    const pinnedCertificate = input.certificate ?? (stored && stored.host === host ? stored.pinnedCertificate : null);
    return { host, port, options, secrets, pinnedCertificate };
  }

  /** Connects once. Stored credentials are used for the fields left empty, but only for the stored address. */
  async test(input: PrinterInput, printerId?: number): Promise<TestResult> {
    const stored = printerId === undefined ? undefined : await this.require(printerId);
    const driver = this.driverOf(stored?.driver ?? input.driver);
    const moved = stored && isElsewhere(stored, input);
    // Stored secrets never travel to an address they were not stored for.
    const config = this.configOf(driver, input, moved ? this.withoutSecrets(stored) : stored);
    return driver.test(config, this.connections.driverContext());
  }

  async discover(timeoutMs = 3000): Promise<FoundPrinter[]> {
    const found = await Promise.all(
      DRIVERS.map((driver) => driver.discover?.(timeoutMs).catch(() => []) ?? Promise.resolve([])),
    );
    const rows = await this.store.list();
    const serials = new Set(rows.map((row) => row.serial));
    const addresses = new Set(rows.map((row) => row.addressKey));
    return found.flat().filter((item) => {
      const driver = driverById(item.driver);
      if (item.serial && serials.has(`${item.driver}:${item.serial}`)) return false;
      return driver !== null && !addresses.has(addressKey(driver, item.host, item.port));
    });
  }

  async require(id: number): Promise<PrinterRow> {
    const row = await this.store.get(id);
    if (!row) throw new PrinterInputError('missing');
    return row;
  }

  /** Tests the connection and stores the printer. Credentials the printer refuses are not stored. */
  async add(actor: PrinterActor, input: PrinterInput): Promise<PrinterRow> {
    const driver = this.driverOf(input.driver);
    const config = this.configOf(driver, input);
    const test = await driver.test(config, this.connections.driverContext());
    if (test.result !== 'ok' && test.result !== 'status_only') throw connectionError('not_added', test);
    const row = await this.insert(driver, config, test, text(input.name) || test.name || driver.name);
    this.store.changed(row.id);
    await this.audit.record('added', actor, row.id, { printerName: row.name });
    return row;
  }

  private async insert(driver: PrinterDriver, config: DriverConfig, test: TestResult, name: string) {
    const serial = test.serial ? `${driver.id}:${test.serial}` : null;
    try {
      return await this.store.tables.printers.insert({
        name,
        driver: driver.id,
        host: config.host,
        port: config.port,
        options: config.options,
        secrets: this.store.encryptSecrets(config.secrets),
        pinnedCertificate: test.certificate ?? config.pinnedCertificate,
        serial,
        addressKey: addressKey(driver, config.host, config.port),
        model: test.model,
      });
    } catch (error) {
      if (error instanceof PluginStorageUniqueViolation) throw new PrinterInputError('added_already');
      throw error;
    }
  }

  /** Changes address or credentials, after testing them. */
  async update(actor: PrinterActor, id: number, input: PrinterInput): Promise<PrinterRow> {
    const stored = await this.require(id);
    const driver = this.driverOf(stored.driver);
    const moved = isElsewhere(stored, input);
    const config = this.configOf(driver, input, moved ? this.withoutSecrets(stored) : stored);
    const test = await driver.test(config, this.connections.driverContext());
    if (test.result !== 'ok' && test.result !== 'status_only') throw connectionError('not_changed', test);
    if (stored.serial && test.serial && stored.serial !== `${driver.id}:${test.serial}`)
      throw new PrinterInputError('other_printer');
    try {
      await this.store.tables.printers.update(
        { id },
        {
          host: config.host,
          port: config.port,
          options: config.options,
          secrets: this.store.encryptSecrets(config.secrets),
          pinnedCertificate: test.certificate ?? config.pinnedCertificate,
          serial: test.serial ? `${driver.id}:${test.serial}` : stored.serial,
          addressKey: addressKey(driver, config.host, config.port),
          model: test.model ?? stored.model,
        },
      );
    } catch (error) {
      if (error instanceof PluginStorageUniqueViolation) throw new PrinterInputError('address_used');
      throw error;
    }
    this.store.changed(id);
    await this.audit.record('changed', actor, id, { printerName: stored.name });
    return this.require(id);
  }

  async rename(actor: PrinterActor | null, id: number, name: string): Promise<void> {
    const stored = await this.require(id);
    const next = text(name);
    if (!next) throw new PrinterInputError('empty_name');
    await this.store.tables.printers.update({ id }, { name: next });
    this.store.changed(id);
    if (actor) await this.audit.record('changed', actor, stored.id, { printerName: next });
  }

  async settings(actor: PrinterActor, id: number, input: PrinterSettingsInput): Promise<PrinterRow> {
    const stored = await this.require(id);
    const patch: Partial<PrinterRow> = {};
    for (const key of ['membersControl', 'membersUpload', 'membersCamera', 'blockOnError', 'blockOnOffline'] as const)
      if (input[key] !== undefined) patch[key] = input[key] === true;
    if (input.noSessionAction !== undefined) {
      if (!NO_SESSION_ACTIONS.includes(input.noSessionAction as NoSessionAction))
        throw new PrinterInputError('setting');
      patch.noSessionAction = input.noSessionAction;
    }
    const assigned = input.resourceId !== undefined && input.resourceId !== stored.resourceId;
    if (assigned) {
      const resourceId = input.resourceId ?? null;
      if (resourceId !== null && !(await this.context.hostData.resources.get(resourceId)))
        throw new PrinterInputError('machine_missing');
      patch.resourceId = resourceId;
    }
    if (Object.keys(patch).length === 0) return stored;
    try {
      await this.store.tables.printers.update({ id }, patch);
    } catch (error) {
      if (error instanceof PluginStorageUniqueViolation) throw new PrinterInputError('machine_taken');
      throw error;
    }
    if (assigned && stored.resourceId !== null) await this.health.release(id, stored.resourceId);
    this.store.changed(id);
    // Taking a printer off a machine is its own action, naming the machine it left.
    const action = assigned ? (patch.resourceId === null ? 'unassigned' : 'assigned') : 'changed';
    await this.audit.record(action, actor, id, {
      printerName: stored.name,
      resourceId: patch.resourceId ?? stored.resourceId ?? undefined,
    });
    return this.require(id);
  }

  async remove(actor: PrinterActor | null, id: number): Promise<void> {
    const stored = await this.require(id);
    // All or nothing: a printer that stays keeps its files.
    await atomically(this.context.persistence, async (scope) => {
      // Slices first: one that finishes now must not leave a file behind.
      await this.slicing.removePrinter(id, scope);
      await this.files.removeAll(id, scope);
      await this.store.tables.printers.delete({ id }, { scope });
    });
    if (stored.resourceId !== null) await this.health.release(id, stored.resourceId);
    this.store.changed(id);
    if (actor) await this.audit.record('deleted', actor, id, { printerName: stored.name });
  }
}
