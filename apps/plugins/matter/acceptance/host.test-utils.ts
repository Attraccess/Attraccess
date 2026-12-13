// Boots the Matter plugin inside a Nest app with the host pieces that matter for it: the record port of the plugin
// storage (the in-memory fake, which applies the same contract as the host's), the host's encryption service, the
// host's plugin audit projection and query scoping over an in-memory audit store, and the SDK's permission guard. The
// engine behind the record port (PostgreSQL, DDL, migrations, adoption) is the host's and is covered by the host's own
// conformance tests.
import type { AuditEntry } from '@attraccess/application-models';
import {
  createInMemoryPluginStorage,
  DualAuthGuard,
  type DeviceProvider,
  type InMemoryPluginStorage,
  type PluginAuditDomainDeclaration,
  type PluginBleContext,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { COMPATIBILITY_TABLE } from '@attraccess/matter-contract';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { join } from 'node:path';
import { PluginAuditHost } from '../../../api/src/audit/plugin-audit-host';
import type { AuditRecorder } from '../../../api/src/audit/recorder/audit-event';
import type { AuditService } from '../../../api/src/audit/audit.service';
import { EncryptionService } from '../../../api/src/encryption/encryption.service';
import {
  registerPluginAuditDomains,
  resetPluginAuditRegistry,
} from '../../../api/src/plugin-system/audit/audit-registry';
import { createPluginAuditContext } from '../../../api/src/plugin-system/runtime/audit-context';
import type { SettingsStoreService } from '../../../api/src/settings/settings-store.service';
import { MatterConnectionService } from '../backend/connection/connection.service';
import sourcePlugin from '../backend/plugin';
import { matterStorage } from '../backend/plugin-storage/access';

export const PLUGIN_ID = 'MatterAcceptance21chr';
export const HOST_VERSION = '2.1.0';

@Controller('unrelated')
class UnrelatedController {
  @Get()
  ping() {
    return { pid: process.pid, ok: true };
  }
}

@Controller('other-plugin')
class OtherPluginController {
  @Get()
  ping() {
    return { plugin: 'other', ok: true };
  }
}

/** The audit log of the installation. It outlives the plugin, like the host's table: pass it to the next boot. */
export type AuditLog = {
  /** The stored entries, oldest first. */
  entries: AuditEntry[];
  /** Events the host's plugin projection refused (outside the declared domain policy). Should always stay empty. */
  rejected: { action: string }[];
};
export const createAuditLog = (): AuditLog => ({ entries: [], rejected: [] });

export type Host = {
  app: INestApplication;
  /** The fake record port behind `context.storage`. */
  storage: InMemoryPluginStorage;
  auditLog: AuditLog;
  context: PluginContext;
  service: MatterConnectionService;
  /** The devices the plugin offers. */
  provider: DeviceProvider | undefined;
  logs: string[];
  close(): Promise<void>;
};

/**
 * `source` runs the plugin through ts-jest, which emits decorator metadata. `bundle` loads the packed esbuild output
 * the real host loads: it has no `design:paramtypes`, so every constructor parameter needs an explicit `@Inject`.
 */
export type PluginSource = 'source' | 'bundle';

function loadPlugin(source: PluginSource) {
  if (source === 'source') return sourcePlugin;
  return require(join(__dirname, '../package/dist/index.js')).default as typeof sourcePlugin;
}

/** The host's recorder and reader over the log: the plugin audit host itself does the projection and the scoping. */
function auditHost(log: AuditLog): PluginAuditHost {
  const recorder: AuditRecorder = {
    async record(event) {
      if (!event.domain) {
        log.rejected.push({ action: event.action });
        return { status: 'unavailable' };
      }
      log.entries.push({
        id: log.entries.length + 1,
        at: new Date(),
        domain: event.domain,
        action: event.action,
        operationId: event.operationId,
        outcome: event.outcome,
        actorId: event.actor.id ?? null,
        subjectType: event.subject?.type,
        subjectId: event.subject?.id,
        details: { ...event.details },
        pluginId: PLUGIN_ID,
      } as unknown as AuditEntry);
      return { status: 'recorded' };
    },
  };
  const reader = {
    async findEntries(filter: Record<string, unknown>, limit: number) {
      const matching = log.entries
        .filter(
          (entry) =>
            (filter.domain === undefined || entry.domain === filter.domain) &&
            (filter.action === undefined || entry.action === filter.action) &&
            (filter.subjectType === undefined || entry.subjectType === filter.subjectType) &&
            (filter.subjectId === undefined || entry.subjectId === filter.subjectId) &&
            (filter.beforeId === undefined || entry.id < (filter.beforeId as number)),
        )
        .reverse();
      return { entries: matching.slice(0, limit), hasMore: matching.length > limit };
    },
  };
  const audit = { read: (query: (r: typeof reader) => unknown) => query(reader) } as unknown as AuditService;
  const settings = { getPlainSetting: async () => null } as unknown as SettingsStoreService;
  return new PluginAuditHost(recorder, audit, settings);
}

export type HostOptions = {
  hostVersion?: string | undefined;
  /** The manifest version, which an npm install takes from the published package. */
  pluginVersion?: string;
  source?: PluginSource;
  /** A restart of the plugin keeps its database and the installation's audit log. */
  storage?: InMemoryPluginStorage;
  auditLog?: AuditLog;
  /** The host's BLE transport (`context.ble`), such as a fake host's `contextFor(PLUGIN_ID)`. */
  ble?: PluginBleContext;
};

export async function bootHost(options: HostOptions = {}): Promise<Host> {
  const plugin = loadPlugin(options.source ?? 'source');
  resetPluginAuditRegistry(); // the registry is process-wide: a second boot in one test starts clean
  registerPluginAuditDomains(
    { name: '@attraccess/plugin-matter', id: PLUGIN_ID },
    plugin.auditDomains as PluginAuditDomainDeclaration[],
  );
  const storage = options.storage ?? createInMemoryPluginStorage(plugin.storage as NonNullable<typeof plugin.storage>);
  const auditLog = options.auditLog ?? createAuditLog();
  const host = auditHost(auditLog);
  const encryption = new EncryptionService(
    new ConfigService({ app: { AUTH_SESSION_SECRET: 'matter-acceptance-encryption-key' } }),
  );
  const logs: string[] = [];
  const sink = (level: string) => (message: unknown) => logs.push(`${level}: ${String(message)}`);
  let provider: DeviceProvider | undefined;
  const context = {
    hostVersion: 'hostVersion' in options ? options.hostVersion : HOST_VERSION,
    manifest: {
      id: PLUGIN_ID,
      name: 'matter',
      version: options.pluginVersion ?? COMPATIBILITY_TABLE[0].plugin,
      pluginDirectory: 'matter',
    },
    storage: storage.storage,
    persistence: storage.persistence,
    audit: createPluginAuditContext(PLUGIN_ID, () => host),
    events: new EventEmitter2(),
    logger: { log: sink('log'), debug: sink('debug'), warn: sink('warn'), error: sink('error') },
    ...(options.ble ? { ble: options.ble } : {}),
    devices: {
      register: (offered: DeviceProvider) => {
        provider = offered;
        return { setReady: () => undefined, changed: () => undefined, unregister: () => undefined };
      },
    },
    secrets: {
      encrypt: (value: string) => encryption.encryptForPlugin(PLUGIN_ID, value),
      decrypt: (value: string) => encryption.decryptForPlugin(PLUGIN_ID, value),
    },
  } as unknown as PluginContext;
  const moduleRef = await Test.createTestingModule({
    imports: [plugin.register(context) as never],
    controllers: [UnrelatedController, OtherPluginController],
  })
    .overrideGuard(DualAuthGuard)
    .useValue({
      canActivate: (execution: {
        switchToHttp(): { getRequest(): { headers: Record<string, string>; user?: unknown } };
      }) => {
        const request = execution.switchToHttp().getRequest();
        const permissions = (request.headers['x-test-permissions'] ?? '').split(',').filter(Boolean);
        request.user = {
          id: Number(request.headers['x-test-user'] ?? 7),
          authenticationMethod: 'session',
          effectivePermissions: new Set(permissions),
        };
        return true;
      },
    })
    .compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  const provided = (plugin.register(context) as { providers?: unknown[] }).providers ?? [];
  const serviceClass = (provided.find((p) => typeof p === 'function' && p.name === 'MatterConnectionService') ??
    MatterConnectionService) as typeof MatterConnectionService;
  const service = moduleRef.get(serviceClass);
  return {
    app,
    storage,
    auditLog,
    context,
    service,
    provider,
    logs,
    close: async () => {
      await app.close();
      resetPluginAuditRegistry();
    },
  };
}

export const ADMIN = { 'x-test-permissions': 'matter.devices.read,matter.devices.manage' };
/** The audit entries recorded so far, oldest first. */
export const auditRows = (host: Host): AuditEntry[] => [...host.auditLog.entries];
/** The rows of the connection settings table. */
export const connectionRows = (host: Host) => matterStorage(host.context).tables.connection.find();
