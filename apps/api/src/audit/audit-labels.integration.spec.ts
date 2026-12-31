import { createPostgresAuditService } from '../database/adapters/audit/postgres-audit-service.test-fixture';
import { AuditLog, Resource, Role, Setting, User } from '@attraccess/database-entities';
import { ResourceType } from '@attraccess/application-models';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { createTestAuditMetrics } from '../database/adapters/audit/audit.test-fixture';
import { registerPluginAuditDomains, resetPluginAuditRegistry } from '../plugin-system/audit/audit-registry';
import { SettingsStoreService } from '../settings/settings-store.service';
import { AuditController } from './audit.controller';
import { AuditQueryService } from './audit-query.service';
import { PluginAuditHost } from './plugin-audit-host';
import { AuditService } from './audit.service';
import { canvasDetails, canvasSaveDetails, diffCanvas } from '../resources/flows/flow-audit';
import { TypeOrmSettingsRows } from '../database/adapters/settings/typeorm-settings-rows';
import { createTestDataSource, closeTestDataSource } from '../test-utils/test-database';

const fixturePluginId = 'abcdefghijklmnopqrstu';

describe('persisted audit names', () => {
  let directory: string;
  let source: DataSource;
  let service: AuditService;
  let controller: AuditController;
  beforeEach(async () => {
    resetPluginAuditRegistry();
    registerPluginAuditDomains({ name: 'labels-fixture-plugin', id: fixturePluginId }, [
      {
        domain: 'demo',
        actions: [
          {
            action: 'demo.publication',
            subjectTypes: ['demo.device'],
            details: { revision: { type: 'number', integer: true, min: 1 } },
          },
        ],
      },
    ]);
    directory = await mkdtemp(join(tmpdir(), 'audit-labels-'));
    source = await createTestDataSource();
    const store = new SettingsStoreService(TypeOrmSettingsRows.forRepository(source.getRepository(Setting)), null);
    service = createPostgresAuditService(source, store, createTestAuditMetrics());
    await service.onModuleInit();
    controller = new AuditController(new AuditQueryService(service, store), {} as never);
    await source.getRepository(User).insert({
      id: 7,
      username: 'Current admin',
      email: 'private@example.test',
      passwordResetToken: 'private-reset-token',
    });
    await source.getRepository(Resource).insert({
      id: 7,
      name: 'Current lathe',
      type: ResourceType.Machine,
      documentationMarkdown: 'private documentation',
    });
  }, 60_000);
  afterEach(async () => {
    resetPluginAuditRegistry();
    await service?.onModuleDestroy();
    await closeTestDataSource(source);
    await rm(directory, { recursive: true, force: true });
  });

  it('returns readable current names from persisted events without selecting private entity fields', async () => {
    await service.record({
      domain: 'resource',
      action: 'maintenance_schedule.updated',
      actor: { id: 7, authenticationMethod: 'session' },
      subject: { type: 'resource', id: 7 },
      details: { scheduleId: 3, name: 'Monthly oiling' },
    });
    const queries: string[] = [];
    // Every pooled connection has its own query runner: observe them all through their shared prototype.
    const runner = source.createQueryRunner();
    const prototype = Object.getPrototypeOf(runner) as typeof runner;
    await runner.release();
    const query = prototype.query;
    const spy = jest.spyOn(prototype, 'query').mockImplementation(function (this: typeof runner, ...args) {
      queries.push(args[0]);
      return query.apply(this, args);
    });
    const { items } = await controller.list({ limit: 50 });
    spy.mockRestore();
    expect(items).toEqual([
      expect.objectContaining({
        actorId: 7,
        actorUsername: 'Current admin',
        actorDisplayName: 'Current admin',
        actorUsernameSource: 'current',
        subjectId: 7,
        subjectLabel: 'Current lathe',
        subjectLabelSource: 'current',
      }),
    ]);
    const nameQueries = queries.filter((sql) => sql.includes('"subject"'));
    // One per kind: the actor's display name, the actor's username and the resource name.
    expect(nameQueries).toHaveLength(3);
    expect(nameQueries.join('\n')).not.toMatch(/email|password|documentation|SELECT \*/i);
    expect(JSON.stringify(items)).not.toContain('private');
  });

  it('labels a user by display name and keeps the username next to it', async () => {
    await source.getRepository(User).update({ id: 7 }, { firstName: 'Ada', lastName: 'Lovelace' });
    await service.record({
      domain: 'identity',
      action: 'identity.user_updated',
      actor: { id: 7, authenticationMethod: 'session' },
      subject: { type: 'identity.user', id: 7 },
      details: { field: 'username' },
    });
    const { items } = await controller.list({ limit: 50 });
    expect(items[0]).toMatchObject({
      actorUsername: 'Current admin',
      actorDisplayName: 'Ada Lovelace',
      subjectLabel: 'Ada Lovelace',
      subjectLabelSource: 'current',
    });
  });

  it('persists flow events, including a degraded large snapshot, and labels them', async () => {
    const actor = { id: 7, authenticationMethod: 'api-token' as const, apiTokenId: 4 };
    const large = {
      nodes: Array.from({ length: 200 }, (_, i) => ({
        id: `node-${i}`,
        type: 'output.test',
        data: { body: 'x'.repeat(4000) },
      })),
      edges: Array.from({ length: 199 }, (_, i) => ({ id: `edge-${i}`, source: `node-${i}`, target: `node-${i + 1}` })),
    };
    const emptied = { nodes: [], edges: [] };
    const changeOf = (before: typeof large, after: typeof emptied) => {
      const diff = diffCanvas(before, after);
      if (!diff) throw new Error('expected a change');
      return diff;
    };
    const events = [
      {
        action: 'resource_flow.updated' as const,
        subject: { type: 'resource' as const, id: 7 },
        details: canvasSaveDetails(large, emptied, changeOf(large, emptied)),
      },
      {
        action: 'flow.canvas_updated' as const,
        subject: { type: 'flow' as const, id: 3 },
        details: canvasSaveDetails(large, emptied, changeOf(large, emptied), 'Door bell'),
      },
      {
        action: 'flow.deleted' as const,
        subject: { type: 'flow' as const, id: 3 },
        details: canvasDetails({ 'before.name': 'Door bell', 'before.enabled': 1 }, large),
      },
      {
        action: 'flow.created' as const,
        subject: { type: 'flow' as const, id: 4 },
        details: { 'after.name': 'Alarm', 'after.enabled': 1 },
      },
      {
        action: 'flow.updated' as const,
        subject: { type: 'flow' as const, id: 3 },
        details: { flowName: 'Door bell', changedFields: '["enabled"]', 'before.enabled': 1, 'after.enabled': 0 },
      },
      {
        action: 'flow_variable.set' as const,
        subject: { type: 'resource' as const, id: 7 },
        details: { scope: 'global', key: 'mode', valueType: 'string', 'after.value': '"on"' },
      },
    ];
    for (const event of events)
      expect(await service.record({ domain: 'resource', actor, ...event })).toEqual({ status: 'recorded' });

    const { items } = await controller.list({ limit: 50 });
    expect(items).toHaveLength(6);
    const byAction = (action: string) => items.filter((entry) => entry.action === action);
    expect(byAction('resource_flow.updated')[0]).toMatchObject({
      subjectType: 'resource',
      subjectLabel: 'Current lathe',
      authenticationMethod: 'api-token',
      apiTokenId: 4,
      details: { snapshotDetail: 'omitted', 'before.nodeCount': 200 },
    });
    expect(byAction('flow.canvas_updated')[0]).toMatchObject({
      subjectType: 'flow',
      subjectLabel: 'Door bell',
      subjectLabelSource: 'recorded',
    });
    expect(byAction('flow.deleted')[0]).toMatchObject({
      subjectLabel: 'Door bell',
      details: { snapshotDetail: 'omitted' },
    });
    expect(byAction('flow.updated')[0]).toMatchObject({ subjectLabel: 'Door bell', subjectLabelSource: 'recorded' });
    expect(byAction('flow.created')[0]).toMatchObject({ subjectType: 'flow', subjectLabel: 'Alarm' });
    expect(byAction('flow_variable.set')[0]).toMatchObject({ subjectType: 'resource', subjectLabel: 'Current lathe' });
    const filtered = await controller.list({ limit: 50, subjectType: 'flow', eventPrefix: 'flow.' });
    expect(filtered.items).toHaveLength(4);
  });

  it('retains recorded names after deletion and never joins plugin target IDs to core resources', async () => {
    await source.getRepository(AuditLog).insert([
      {
        at: new Date(),
        domain: 'resource',
        pluginId: 'core',
        action: 'resource.deleted',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        apiTokenId: null,
        outcome: 'succeeded',
        subjectType: 'resource',
        subjectId: 7,
        details: { actorUsername: 'Original admin', 'before.name': 'Original lathe' },
      },
    ]);
    expect(
      await new PluginAuditHost(service).record({
        pluginId: fixturePluginId,
        action: 'demo.publication',
        operationId: randomUUID(),
        principal: { userId: 7, authenticationMethod: 'session' },
        outcome: 'succeeded',
        subject: { type: 'demo.device', id: 7 },
        details: { revision: 2 },
      }),
    ).toEqual({ status: 'recorded' });
    const live = await controller.list({ limit: 50 });
    expect(live.items.find((entry) => entry.domain === 'demo')?.subjectLabel).toBeUndefined();
    await source.getRepository(Resource).delete(7);
    await source.getRepository(User).delete(7);
    const { items } = await controller.list({ limit: 50 });
    expect(items.find((entry) => entry.domain === 'resource')).toMatchObject({
      actorId: 7,
      actorUsername: 'Original admin',
      actorUsernameSource: 'recorded',
      subjectId: 7,
      subjectLabel: 'Original lathe',
      subjectLabelSource: 'recorded',
    });
    expect(items.find((entry) => entry.domain === 'demo')).toMatchObject({ actorId: 7, subjectId: 7 });
    expect(items.find((entry) => entry.domain === 'demo')?.actorUsername).toBeUndefined();
    expect(await source.getRepository(AuditLog).count()).toBe(2);
  });

  it('labels role entries with the current role name, and a deleted role with its recorded key', async () => {
    const roles = source.getRepository(Role);
    const [kept, gone] = await roles.save([
      roles.create({ key: 'workshop-lead', name: 'Workshop lead', description: '' }),
      roles.create({ key: 'temp-helper', name: 'Temporary helper', description: '' }),
    ]);
    const record = (action: string, role: Role) =>
      service.record({
        domain: 'identity',
        action,
        actor: { id: 7, authenticationMethod: 'session' },
        subject: { type: 'identity.role', id: role.id },
        details: { role: role.key },
      });
    await record('identity.role_created', kept);
    await record('identity.role_updated', kept);
    await record('identity.role_deleted', gone);
    await roles.delete(gone.id);

    const { items } = await controller.list({ limit: 50 });
    const labels = items.map((entry) => [entry.action, entry.subjectLabel, entry.subjectLabelSource]);
    expect(labels).toEqual([
      ['identity.role_deleted', 'temp-helper', 'recorded'],
      ['identity.role_updated', 'Workshop lead', 'current'],
      ['identity.role_created', 'Workshop lead', 'current'],
    ]);
  });

  it('uses recorded MQTT names without joining coincident resource IDs', async () => {
    await service.record({
      domain: 'administration',
      action: 'mqtt_server.deleted',
      actor: { id: 7, authenticationMethod: 'session' },
      subject: { type: 'mqtt-server', id: 7 },
      details: { serverName: 'Former workshop broker', host: 'mqtt.example.test', port: 1883, useTls: 0 },
    });
    const { items } = await controller.list({ domain: 'administration' });
    expect(items).toEqual([
      expect.objectContaining({
        subjectId: 7,
        subjectLabel: 'Former workshop broker',
        subjectLabelSource: 'recorded',
      }),
    ]);
  });

  it('labels deleted plugin archives and retries with the recorded plugin name', async () => {
    for (const action of ['plugin.zip_deleted', 'plugin.retry_requested']) {
      await service.record({
        domain: 'administration',
        action,
        actor: { id: 7, authenticationMethod: 'session' },
        subject: { type: 'plugin-package', id: 4242 },
        details: { pluginId: 'my-plugin-dir', pluginName: 'my-plugin', pluginVersion: '1.2.3', restartRequested: 1 },
      });
    }
    const { items } = await controller.list({ domain: 'administration' });
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item).toMatchObject({ subjectLabel: 'my-plugin', subjectLabelSource: 'recorded' });
      expect(item.details).toMatchObject({ pluginName: 'my-plugin', pluginVersion: '1.2.3' });
    }
  });

  it('labels the deleted data of a plugin whose name is unknown with its plugin id', async () => {
    await service.record({
      domain: 'administration',
      action: 'plugin.data_deleted',
      actor: { id: 7, authenticationMethod: 'session' },
      subject: { type: 'plugin-package', id: 4243 },
      details: {
        pluginId: 'orphanPluginId0000001',
        tables: 0,
        readers: 1,
        bleEndpoints: 0,
        protected: 0,
        source: 'removed-plugin',
      },
    });
    const { items } = await controller.list({ domain: 'administration' });
    expect(items[0]).toMatchObject({ subjectLabel: 'orphanPluginId0000001', subjectLabelSource: 'recorded' });
  });

  it('keeps recorded SSO provider names after deletion and labels provisioning targets as users', async () => {
    await source.getRepository(AuditLog).insert([
      {
        at: new Date(),
        domain: 'sso',
        pluginId: null,
        action: 'sso.provider.deleted',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        apiTokenId: null,
        outcome: 'succeeded',
        subjectType: 'sso.provider',
        subjectId: 7,
        details: { before: JSON.stringify({ id: 7, name: 'Former identity provider' }), after: 'null' },
      },
      {
        at: new Date(),
        domain: 'sso',
        pluginId: null,
        action: 'sso.provisioning.user_created',
        operationId: randomUUID(),
        actorId: null,
        authenticationMethod: null,
        apiTokenId: null,
        outcome: 'succeeded',
        subjectType: 'user',
        subjectId: 7,
        details: {},
      },
    ]);
    const { items } = await controller.list({ domain: 'sso', limit: 50 });
    expect(items.find((entry) => entry.subjectType === 'sso.provider')).toMatchObject({
      subjectLabel: 'Former identity provider',
      subjectLabelSource: 'recorded',
    });
    expect(items.find((entry) => entry.subjectType === 'user')).toMatchObject({
      subjectLabel: 'Current admin',
      subjectLabelSource: 'current',
    });
    expect(JSON.stringify(items)).not.toContain('private');
    await source.getRepository(User).delete(7);
    const deleted = await controller.list({ domain: 'sso', limit: 50 });
    expect(deleted.items.find((entry) => entry.subjectType === 'user')?.subjectLabel).toBeUndefined();
    expect(deleted.items.find((entry) => entry.subjectType === 'sso.provider')?.subjectLabel).toBe(
      'Former identity provider',
    );
  });
});
