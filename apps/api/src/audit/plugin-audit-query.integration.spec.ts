import { AuditLog, Setting } from '@attraccess/database-entities';
import { PLUGIN_AUDIT_SYSTEM_PRINCIPAL, type PluginAuditEvent } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { createTestAuditMetrics } from '../database/adapters/audit/audit.test-fixture';
import { createPostgresAuditService } from '../database/adapters/audit/postgres-audit-service.test-fixture';
import { TypeOrmSettingsRows } from '../database/adapters/settings/typeorm-settings-rows';
import { registerPluginAuditDomains, resetPluginAuditRegistry } from '../plugin-system/audit/audit-registry';
import { createPluginAuditContext } from '../plugin-system/runtime/audit-context';
import { SettingsStoreService } from '../settings/settings-store.service';
import { closeTestDataSource, createTestDataSource } from '../test-utils/test-database';
import type { AuditService } from './audit.service';
import { PluginAuditHost } from './plugin-audit-host';

const OWNER = 'ownerplugin0000000001';
const OTHER = 'otherplugin0000000001';
const LEGACY = 'legacyfolder000000001';

const event = (action: string, subjectId: number, subjectType = 'lockdemo.node'): PluginAuditEvent => ({
  action,
  operationId: randomUUID(),
  principal: PLUGIN_AUDIT_SYSTEM_PRINCIPAL,
  outcome: 'succeeded',
  subject: { type: subjectType, id: subjectId },
  details: { origin: 'keypad' },
});

describe('plugin audit read API', () => {
  let source: DataSource;
  let audit: AuditService;
  let settings: SettingsStoreService;
  let host: PluginAuditHost;

  /** Registers the test domains, the owner's under `ownerId`. */
  const registerDomains = (ownerId: string) => {
    resetPluginAuditRegistry();
    const actions = (domain: string) => [
      {
        action: `${domain}.lock_operated`,
        subjectTypes: [`${domain}.node`],
        details: { origin: { type: 'string' as const, oneOf: ['keypad', 'manual'] } },
      },
      {
        action: `${domain}.node_unreachable`,
        subjectTypes: [`${domain}.node`],
        details: { origin: { type: 'string' as const, oneOf: ['keypad', 'manual'] } },
      },
    ];
    registerPluginAuditDomains({ name: 'owner', id: ownerId }, [{ domain: 'lockdemo', actions: actions('lockdemo') }]);
    registerPluginAuditDomains({ name: 'other', id: OTHER }, [{ domain: 'otherdemo', actions: actions('otherdemo') }]);
  };

  beforeAll(async () => {
    registerDomains(OWNER);
    source = await createTestDataSource();
    settings = new SettingsStoreService(TypeOrmSettingsRows.forRepository(source.getRepository(Setting)), null);
    audit = createPostgresAuditService(source, settings, createTestAuditMetrics());
    await audit.onModuleInit();
    host = new PluginAuditHost(audit, audit, settings);
  }, 60_000);
  beforeEach(async () => {
    await source.getRepository(AuditLog).clear();
  });
  afterAll(async () => {
    resetPluginAuditRegistry();
    await audit?.onModuleDestroy();
    await closeTestDataSource(source);
  });

  const recordAs = async (pluginId: string, value: PluginAuditEvent) =>
    expect(await host.record({ ...value, pluginId })).toEqual({ status: 'recorded' });

  it("returns only the calling plugin's own entries, never core or another plugin's", async () => {
    await recordAs(OWNER, event('lockdemo.lock_operated', 1));
    await recordAs(OTHER, event('otherdemo.lock_operated', 1, 'otherdemo.node'));
    await audit.record({
      domain: 'resource',
      action: 'resource.deleted',
      actor: { id: 1, authenticationMethod: 'session' },
      subject: { type: 'resource', id: 1 },
      details: { 'before.name': 'Lathe', 'before.type': 'machine' },
    });
    const own = createPluginAuditContext(OWNER, () => host);
    const page = await own.query?.({});
    expect(page).toMatchObject({ status: 'ok', nextCursor: null });
    if (page?.status !== 'ok') throw new Error('unavailable');
    expect(page.items.map((item) => item.action)).toEqual(['lockdemo.lock_operated']);
    expect(page.items[0]).toMatchObject({
      domain: 'lockdemo',
      actor: { kind: 'system' },
      subject: { type: 'lockdemo.node', id: 1 },
      details: { origin: 'keypad' },
    });
    // Naming another plugin's or a core domain, action or subject type matches nothing.
    for (const query of [
      { domain: 'otherdemo' },
      { domain: 'resource' },
      { action: 'otherdemo.lock_operated' },
      { actionPrefix: 'otherdemo.' },
      { actionPrefix: 'resource' },
      { subject: { type: 'otherdemo.node' } },
    ]) {
      expect(await own.query?.(query)).toEqual({ status: 'ok', items: [], nextCursor: null });
    }
    // The plugin cannot widen the scope by passing another pluginId.
    expect(await own.query?.({ pluginId: OTHER } as never)).toMatchObject({
      status: 'ok',
      items: [{ domain: 'lockdemo' }],
    });
  });

  it('filters by subject and action prefix and pages with a cursor, newest first', async () => {
    for (let index = 0; index < 5; index += 1) await recordAs(OWNER, event('lockdemo.lock_operated', 7));
    await recordAs(OWNER, event('lockdemo.node_unreachable', 7));
    await recordAs(OWNER, event('lockdemo.lock_operated', 8));
    const own = createPluginAuditContext(OWNER, () => host);
    const first = await own.query?.({
      subject: { type: 'lockdemo.node', id: 7 },
      actionPrefix: 'lockdemo.lock_',
      limit: 2,
    });
    if (first?.status !== 'ok') throw new Error('unavailable');
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const ids = [...first.items.map((item) => Number(item.id))];
    let cursor = first.nextCursor;
    while (cursor) {
      const next = await own.query?.({
        subject: { type: 'lockdemo.node', id: 7 },
        actionPrefix: 'lockdemo.lock_',
        limit: 2,
        cursor,
      });
      if (next?.status !== 'ok') throw new Error('unavailable');
      ids.push(...next.items.map((item) => Number(item.id)));
      cursor = next.nextCursor;
    }
    expect(ids).toHaveLength(5);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
    expect(await own.query?.({ cursor: 'not-a-cursor' })).toEqual({ status: 'ok', items: [], nextCursor: null });
  });

  it('also returns the entries recorded under the legacy ids of the plugin, never under ids it did not have', async () => {
    // Before its id followed its name, the plugin recorded under its folder's id.
    registerDomains(LEGACY);
    try {
      await recordAs(LEGACY, event('lockdemo.lock_operated', 1));
    } finally {
      registerDomains(OWNER);
    }
    await recordAs(OWNER, event('lockdemo.lock_operated', 2));
    await recordAs(OTHER, event('otherdemo.lock_operated', 3, 'otherdemo.node'));

    const subjects = async (legacyIds: readonly string[]) => {
      const page = await createPluginAuditContext(
        OWNER,
        () => host,
        () => legacyIds,
      ).query?.({});
      if (page?.status !== 'ok') throw new Error('unavailable');
      return page.items.map((item) => item.subject.id);
    };
    expect(await subjects([LEGACY])).toEqual([2, 1]);
    expect(await subjects([])).toEqual([2]);
    // A legacy id never widens the read to another plugin's domains.
    expect(await subjects([LEGACY, OTHER])).toEqual([2, 1]);
    // The plugin cannot pass legacy ids itself.
    const own = createPluginAuditContext(OWNER, () => host);
    const page = await own.query?.({ legacyPluginIds: [LEGACY] } as never);
    expect(page?.status === 'ok' && page.items.map((item) => item.subject.id)).toEqual([2]);
  });

  it('respects the retention cutoff', async () => {
    await recordAs(OWNER, event('lockdemo.lock_operated', 3));
    const own = createPluginAuditContext(OWNER, () => host);
    const before = await own.query?.({});
    expect(before?.status === 'ok' && before.items.map((item) => item.subject.id)).toEqual([3]);
    // Entries are immutable, so the clock moves past the retention period instead (default 90 days).
    jest.useFakeTimers({
      now: Date.now() + 400 * 24 * 3_600_000,
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'setInterval',
        'clearTimeout',
        'clearInterval',
        'queueMicrotask',
        'hrtime',
        'performance',
      ],
    });
    try {
      expect(await own.query?.({})).toEqual({ status: 'ok', items: [], nextCursor: null });
    } finally {
      jest.useRealTimers();
    }
  });

  it('reports an unreadable store as unavailable, never as an empty history', async () => {
    const broken = new PluginAuditHost(
      audit,
      { read: async () => Promise.reject(new Error('store closed')) } as unknown as AuditService,
      settings,
    );
    expect(await createPluginAuditContext(OWNER, () => broken).query?.({})).toEqual({ status: 'unavailable' });
    expect(await createPluginAuditContext(OWNER, () => new PluginAuditHost(audit)).query?.({})).toEqual({
      status: 'unavailable',
    });
    expect(
      await createPluginAuditContext(OWNER, () => ({ record: async () => ({ status: 'recorded' }) })).query?.({}),
    ).toEqual({ status: 'unavailable' });
    expect(
      await createPluginAuditContext(OWNER, () => {
        throw new Error('no foundation');
      }).query?.({}),
    ).toEqual({ status: 'unavailable' });
  });
});
