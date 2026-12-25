// Adding, testing, changing and deleting printers. Credentials are stored encrypted and never handed back.
import { Inject, Injectable } from '@nestjs/common';
import { PluginStorageUniqueViolation, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { PrinterAudit, type PrinterActor } from '../audit';
import { PLUGIN_CONTEXT } from '../constants';
import type { DriverConfig, FoundPrinter, PrinterDriver, TestResult } from '../drivers/contract';
import { DRIVERS, driverById } from '../drivers/registry';
import { PrinterFiles } from '../files/file.service';
import { NO_SESSION_ACTIONS, type NoSessionAction, type PrinterRow } from '../storage';
import { PrinterConnections } from './connections.service';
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

export class PrinterInputError extends Error {
  constructor(
    readonly code: 'invalid' | 'duplicate' | 'assigned' | 'resource_missing' | 'missing' | 'connection',
    message: string,
    readonly test?: TestResult,
  ) {
    super(message);
    this.name = 'PrinterInputError';
  }
}

const HOST = /^(?:[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,62})?\.)*[A-Za-z0-9_-]{1,63}\.?$|^[0-9a-fA-F:.]+$/;
const OPTION_KEYS = ['serial', 'username'] as const;
const SECRET_KEYS = ['accessCode', 'apiKey', 'password'] as const;

const text = (value: unknown, max = 255): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

@Injectable()
export class PrinterAdmin {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterHealth) private readonly health: PrinterHealth,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
  ) {}

  private driverOf(id: string | undefined): PrinterDriver {
    const driver = driverById(id ?? '');
    if (!driver) throw new PrinterInputError('invalid', 'Unknown printer brand.');
    return driver;
  }

  /** Host names, IPv4 and IPv6 addresses without scheme, port or path. */
  private hostOf(value: unknown): string {
    const host = text(value).replace(/^\[|\]$/g, '');
    if (!host || !HOST.test(host)) throw new PrinterInputError('invalid', 'Enter a host name or an IP address.');
    return host;
  }

  /** What is new in `input`; blank secrets keep the stored one. */
  private configOf(driver: PrinterDriver, input: PrinterInput, stored?: PrinterRow): DriverConfig {
    const host = input.host === undefined && stored ? stored.host : this.hostOf(input.host);
    const port = input.port === undefined ? (stored?.port ?? null) : input.port;
    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535))
      throw new PrinterInputError('invalid', 'The port is not valid.');
    const options = { ...((stored?.options ?? {}) as Record<string, string>) };
    for (const key of OPTION_KEYS) if (input[key] !== undefined) options[key] = text(input[key]);
    const secrets = stored ? this.store.secretsOf(stored) : {};
    for (const key of SECRET_KEYS) if (text(input[key], 500)) secrets[key] = text(input[key], 500);
    for (const field of driver.setup.filter((item) => item.required)) {
      const value = field.key === 'host' ? host : (options[field.key] ?? secrets[field.key]);
      if (!value) throw new PrinterInputError('invalid', `${field.label.en} is required.`);
    }
    // A pinned certificate belongs to the address it was seen at: a new one has to be accepted again.
    const pinnedCertificate = input.certificate ?? (stored && stored.host === host ? stored.pinnedCertificate : null);
    return { host, port, options, secrets, pinnedCertificate };
  }

  /** Connects once. Stored credentials are used for the fields left empty, but only for the stored address. */
  async test(input: PrinterInput, printerId?: number): Promise<TestResult> {
    const stored = printerId === undefined ? undefined : await this.require(printerId);
    const driver = this.driverOf(stored?.driver ?? input.driver);
    const moved = stored && input.host !== undefined && this.hostOf(input.host) !== stored.host;
    // Stored secrets never travel to an address they were not stored for.
    const config = this.configOf(driver, input, moved ? undefined : stored);
    return driver.test(config, this.connections.driverContext());
  }

  async discover(timeoutMs = 3000): Promise<FoundPrinter[]> {
    const found = await Promise.all(
      DRIVERS.map((driver) => driver.discover?.(timeoutMs).catch(() => []) ?? Promise.resolve([])),
    );
    const known = new Set((await this.store.list()).flatMap((row) => [`${row.driver}:${row.host}`, row.serial]));
    return found.flat().filter((item) => !known.has(`${item.driver}:${item.host}`) && !known.has(item.serial));
  }

  async require(id: number): Promise<PrinterRow> {
    const row = await this.store.get(id);
    if (!row) throw new PrinterInputError('missing', 'The printer does not exist.');
    return row;
  }

  /** Tests the connection and stores the printer. Credentials the printer refuses are not stored. */
  async add(actor: PrinterActor, input: PrinterInput): Promise<PrinterRow> {
    const driver = this.driverOf(input.driver);
    const config = this.configOf(driver, input);
    const test = await driver.test(config, this.connections.driverContext());
    if (test.result !== 'ok' && test.result !== 'status_only')
      throw new PrinterInputError('connection', `The printer could not be added: ${test.result}`, test);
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
        addressKey: `${driver.id}:${config.host.toLowerCase()}:${config.port ?? ''}`,
        model: test.model,
      });
    } catch (error) {
      if (error instanceof PluginStorageUniqueViolation)
        throw new PrinterInputError('duplicate', 'This printer has been added already.');
      throw error;
    }
  }

  /** Changes address or credentials, after testing them. */
  async update(actor: PrinterActor, id: number, input: PrinterInput): Promise<PrinterRow> {
    const stored = await this.require(id);
    const driver = this.driverOf(stored.driver);
    const moved = input.host !== undefined && this.hostOf(input.host) !== stored.host;
    const config = this.configOf(driver, input, moved ? { ...stored, secrets: this.store.encryptSecrets({}) } : stored);
    const test = await driver.test(config, this.connections.driverContext());
    if (test.result !== 'ok' && test.result !== 'status_only')
      throw new PrinterInputError('connection', `The printer could not be changed: ${test.result}`, test);
    if (stored.serial && test.serial && stored.serial !== `${driver.id}:${test.serial}`)
      throw new PrinterInputError('invalid', 'This address belongs to another printer. Add it as a new one.');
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
          addressKey: `${driver.id}:${config.host.toLowerCase()}:${config.port ?? ''}`,
          model: test.model ?? stored.model,
        },
      );
    } catch (error) {
      if (error instanceof PluginStorageUniqueViolation)
        throw new PrinterInputError('duplicate', 'Another printer uses this address already.');
      throw error;
    }
    this.store.changed(id);
    await this.audit.record('changed', actor, id, { printerName: stored.name });
    return this.require(id);
  }

  async rename(actor: PrinterActor | null, id: number, name: string): Promise<void> {
    const stored = await this.require(id);
    const next = text(name);
    if (!next) throw new PrinterInputError('invalid', 'The name is empty.');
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
        throw new PrinterInputError('invalid', 'Unknown setting.');
      patch.noSessionAction = input.noSessionAction;
    }
    const assigned = input.resourceId !== undefined && input.resourceId !== stored.resourceId;
    if (assigned) {
      const resourceId = input.resourceId ?? null;
      if (resourceId !== null && !(await this.context.hostData.resources.get(resourceId)))
        throw new PrinterInputError('resource_missing', 'The machine does not exist.');
      patch.resourceId = resourceId;
    }
    if (Object.keys(patch).length === 0) return stored;
    try {
      await this.store.tables.printers.update({ id }, patch);
    } catch (error) {
      if (error instanceof PluginStorageUniqueViolation)
        throw new PrinterInputError('assigned', 'The machine has a printer already.');
      throw error;
    }
    if (assigned && stored.resourceId !== null) await this.health.release(stored.resourceId);
    this.store.changed(id);
    await this.audit.record(assigned ? 'assigned' : 'changed', actor, id, {
      printerName: stored.name,
      resourceId: patch.resourceId ?? stored.resourceId ?? undefined,
    });
    return this.require(id);
  }

  async remove(actor: PrinterActor | null, id: number): Promise<void> {
    const stored = await this.require(id);
    await this.files.removeAll(id);
    await this.store.tables.printers.delete({ id });
    if (stored.resourceId !== null) await this.health.release(stored.resourceId);
    this.store.changed(id);
    if (actor) await this.audit.record('deleted', actor, id, { printerName: stored.name });
  }
}
