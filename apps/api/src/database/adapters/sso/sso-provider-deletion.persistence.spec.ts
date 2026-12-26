import { SsoRoleHandling, SSOProviderType } from '@attraccess/application-models';
import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { AuditRecorder } from '../../../audit/recorder/audit-event';
import { LicenseGuard, REQUIRE_LICENSE_MODULE_KEY } from '../../../license/license.guard';
import { LicenseModuleType } from '../../../license/license.service';
import { SsoProviderAdministrationService } from '../../../users-and-auth/auth/sso/providers/provider-administration.service';
import { SsoProviderDeletionController } from '../../../users-and-auth/auth/sso/sso-provider-deletion.controller';
import { SSOService } from '../../../users-and-auth/auth/sso/sso.service';
import { UserPermissionsChangedEvent } from '../../../users-and-auth/rbac/events/user-permissions-changed.event';
import { RbacService } from '../../../users-and-auth/rbac/rbac.service';
import { SsoProviderRolesService } from '../../../users-and-auth/rbac/sso-provider-roles.service';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TransactionContextResolver } from '../transaction-context';
import { TypeOrmRbacStore } from '../users/typeorm-rbac.store';
import { TypeOrmSsoProviderStore } from './typeorm-sso-provider-store';

jest.setTimeout(60_000);

const ADMIN = 1;
const MEMBER = 2;
const PERMISSIONS = ['system.sso.manage', 'users.roles.manage', 'a.read', 'b.write'];
const EVERYTHING = new Set(PERMISSIONS);

describe('Deleting an SSO provider (API on real PostgreSQL)', () => {
  let fixture: PostgresDatabaseFixture;
  let source: DataSource;
  let app: INestApplication;
  let rbac: RbacService;
  let store: TypeOrmRbacStore;
  let providers: TypeOrmSsoProviderStore;
  let uow: ReturnType<typeof unitOfWorkFor>;
  let recorder: { record: jest.Mock };
  const permissionsChanged = jest.fn();
  const publish = jest.fn(async () => 1);
  let actor: { id: number; effectivePermissions: Set<string> };

  const query = (sql: string, parameters?: unknown[]) => source.query(sql, parameters);
  const assignments = async () =>
    (
      await query(
        `SELECT "userId", "roleId", "source", "ssoProviderId" FROM "user_role" ORDER BY "userId", "roleId", "source"`,
      )
    ).map((r: { userId: number; roleId: number; source: string; ssoProviderId: number | null }) =>
      [r.userId, r.roleId, r.source, r.ssoProviderId].join(':'),
    );
  const providerIds = async () =>
    (await query('SELECT "id" FROM "sso_provider" ORDER BY "id"')).map((r: { id: number }) => r.id);
  const sso = (userId: number, roleId: number, providerId = 5, createdAt = '2026-01-01') =>
    query(
      `INSERT INTO "user_role" ("userId", "roleId", "source", "ssoProviderType", "ssoProviderId", "externalValue", "createdAt")
       VALUES ($1, $2, 'sso', 'oidc', $3, 'group', $4)`,
      [userId, roleId, providerId, createdAt],
    );
  const link = (userId: number, providerId: number) =>
    query(
      `INSERT INTO "authentication_detail" ("userId", "type", "providerType", "providerId", "ssoSubject")
       VALUES ($1, 'sso', 'OIDC', $2, $3)`,
      [userId, providerId, `subject-${userId}`],
    );
  const manual = (userId: number, roleId: number) =>
    query(`INSERT INTO "user_role" ("userId", "roleId", "source") VALUES ($1, $2, 'manual')`, [userId, roleId]);
  const remove = (roleHandling?: string, id = 5) =>
    request(app.getHttpServer())
      .delete(`/auth/sso/providers/${id}`)
      .query(roleHandling ? { roleHandling } : {});
  const impact = () => request(app.getHttpServer()).get('/auth/sso/providers/5/role-impact');

  beforeAll(async () => {
    fixture = await PostgresDatabaseFixture.create();
    source = await fixture.open();
    uow = unitOfWorkFor(source);
    store = new TypeOrmRbacStore(source, new TransactionContextResolver(source, uow));
    recorder = { record: jest.fn() };
    const audit = recorder as unknown as AuditRecorder;
    providers = new TypeOrmSsoProviderStore(source, audit);
    const events = new EventEmitter2();
    events.on(UserPermissionsChangedEvent.EVENT_NAME, permissionsChanged);
    rbac = new RbacService(store, uow, events, { publish } as never, audit);
    const sso = new SSOService(
      providers,
      { verifyLicense: async () => undefined } as never,
      { decryptIfEncrypted: (value: string) => value } as never,
      audit,
    );
    const administration = new SsoProviderAdministrationService(
      sso,
      rbac,
      new SsoProviderRolesService(store),
      // no user signs in with these providers; deleting providers with users is covered next to the users
      {
        plan: async () => ({ linkedUserIds: [], deletableUserIds: [], kept: {} }),
        release: async () => ({
          summary: { handling: null, linked: 0, kept: 0, deleted: 0 },
          freedUserIds: [],
          deleted: [],
        }),
      } as never,
      {} as never,
      { isMailConfigured: async () => true, notifySsoAccessRemoved: () => undefined } as never,
      {} as never,
      audit,
    );

    const module = await Test.createTestingModule({
      controllers: [SsoProviderDeletionController],
      providers: [{ provide: SsoProviderAdministrationService, useValue: administration }],
    })
      .overrideGuard(LicenseGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(DualAuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp(): { getRequest(): { user?: unknown } } }) => {
          context.switchToHttp().getRequest().user = { ...actor, authenticationMethod: 'session' };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    await app.init();
    // the released track has this unique constraint
    expect(await query(`SELECT 1 FROM pg_constraint WHERE conname = 'UQ_user_role'`)).toHaveLength(1);
  });

  afterAll(async () => {
    await app.close();
    await fixture.close();
  });

  beforeEach(async () => {
    for (const table of [
      'authentication_detail',
      'user_role',
      'role_permission',
      'role',
      'permission',
      'user',
      'sso_provider',
    ]) {
      await query(`DELETE FROM "${table}"`);
    }
    for (const key of PERMISSIONS) {
      await query(`INSERT INTO "permission" ("key", "label", "description", "category") VALUES ($1,$1,$1,'x')`, [key]);
    }
    await query(
      `INSERT INTO "role" ("id", "key", "name", "description", "isSystemManaged", "isDefault") VALUES (1,'administrator','Admin','',true,false),(2,'member','Member','',false,false)`,
    );
    await query(`INSERT INTO "role_permission" ("roleId", "permissionKey") VALUES (1,'a.read'),(2,'b.write')`);
    await query(
      `INSERT INTO "user" ("id", "username", "email") VALUES (10,'a','a@example.test'),(11,'b','b@example.test'),(12,'c','c@example.test'),(99,'actor','actor@example.test')`,
    );
    await query(`INSERT INTO "sso_provider" ("id", "name", "type") VALUES (5,'Five','OIDC'),(9,'Nine','OIDC')`);
    // a role sync writes only for users who are linked to the provider
    await link(10, 5);
    actor = { id: 99, effectivePermissions: EVERYTHING };
    recorder.record.mockReset().mockResolvedValue({ status: 'recorded' });
    await rbac.invalidateAllPermissions();
    permissionsChanged.mockClear();
    publish.mockClear();
  });

  const auditedRoles = () => JSON.parse(recorder.record.mock.calls.at(-1)?.[0].details.roles);

  it('"delete" removes the provider and its assignments only, and rights stop at once', async () => {
    await manual(99, ADMIN);
    await sso(10, MEMBER);
    await sso(11, MEMBER, 9);
    await manual(12, MEMBER);
    expect(await rbac.getEffectivePermissions(10)).toContain('b.write');

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await providerIds()).toEqual([9]);
    expect(await assignments()).toEqual(['11:2:sso:9', '12:2:manual:', '99:1:manual:']);
    expect(await rbac.getEffectivePermissions(10)).not.toContain('b.write');
    expect(permissionsChanged).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(auditedRoles()).toEqual({ handling: 'delete', affectedUsers: 1, administratorKept: false });
  });

  it('"convert" keeps the roles as manual ones, which can then be revoked', async () => {
    await sso(10, MEMBER, 5, '2025-06-01T00:00:00Z');
    await expect(rbac.revokeRole(10, MEMBER, EVERYTHING)).rejects.toThrow('not manually assigned');

    await remove(SsoRoleHandling.CONVERT).expect(200);

    expect(await assignments()).toEqual(['10:2:manual:']);
    expect(await query('SELECT "ssoProviderType", "externalValue", "createdAt" FROM "user_role"')).toEqual([
      { ssoProviderType: null, externalValue: null, createdAt: new Date('2025-06-01T00:00:00Z') },
    ]);
    await rbac.revokeRole(10, MEMBER, EVERYTHING);
    expect(await assignments()).toEqual([]);
  });

  it('"convert" leaves one manual row for a role already held manually', async () => {
    await sso(10, MEMBER);
    await manual(10, MEMBER);

    await remove(SsoRoleHandling.CONVERT).expect(200);

    expect(await assignments()).toEqual(['10:2:manual:']);
  });

  it.each([
    [SsoRoleHandling.DELETE, []],
    [SsoRoleHandling.CONVERT, ['10:2:manual:', '11:2:manual:']],
  ])('"%s" counts users who are not deleted, but handles those of deleted ones too', async (handling, left) => {
    await sso(10, MEMBER);
    await sso(11, MEMBER);
    await query('UPDATE "user" SET "deletedAt" = now() WHERE "id" = 11');

    await expect(impact().expect(200)).resolves.toMatchObject({
      body: { affectedUserCount: 1, hasRoleAssignments: true, deleteRolesRefusal: null },
    });
    await remove(handling).expect(200);
    expect(await assignments()).toEqual(left);
    expect(auditedRoles()).toMatchObject({ handling, affectedUsers: 1 });
  });

  it('refuses without a choice while assignments exist, and needs none without them', async () => {
    await sso(10, MEMBER);

    await remove().expect(409);
    await remove('keep').expect(400);
    expect(await providerIds()).toEqual([5, 9]);
    expect(await assignments()).toEqual(['10:2:sso:5']);
    expect(permissionsChanged).not.toHaveBeenCalled();

    await remove(undefined, 9).expect(200);
    expect(await providerIds()).toEqual([5]);
    expect(auditedRoles()).toEqual({ handling: null, affectedUsers: 0, administratorKept: false });
  });

  it.each([
    ['without users.roles.manage', ['system.sso.manage', 'a.read', 'b.write'], 'MISSING_ROLE_MANAGEMENT'],
    ['below the permission ceiling', ['system.sso.manage', 'users.roles.manage'], 'ROLES_EXCEED_OWN_PERMISSIONS'],
  ])('refuses "delete" for an actor %s, but lets them convert', async (_name, permissions, refusal) => {
    await sso(10, MEMBER);
    actor = { id: 99, effectivePermissions: new Set(permissions) };

    await expect(impact().expect(200)).resolves.toMatchObject({ body: { deleteRolesRefusal: refusal } });
    await remove(SsoRoleHandling.DELETE).expect(403);
    expect(await providerIds()).toEqual([5, 9]);
    expect(await assignments()).toEqual(['10:2:sso:5']);

    await remove(SsoRoleHandling.CONVERT).expect(200);
  });

  it('needs system.sso.manage and the SSO license on both routes', async () => {
    actor = { id: 99, effectivePermissions: new Set(['users.roles.manage', 'a.read', 'b.write']) };

    await impact().expect(403);
    await remove().expect(403);
    expect(await providerIds()).toEqual([5, 9]);
    expect(Reflect.getMetadata(REQUIRE_LICENSE_MODULE_KEY, SsoProviderDeletionController)).toBe(LicenseModuleType.SSO);
  });

  it('counts dormant permissions of an unloaded plugin towards the ceiling', async () => {
    await query(
      `INSERT INTO "permission" ("key", "label", "description", "category", "available") VALUES ('gone.plugin','x','x','x',false)`,
    );
    await query(`INSERT INTO "role_permission" ("roleId", "permissionKey") VALUES (2,'gone.plugin')`);
    await sso(10, MEMBER);

    await remove(SsoRoleHandling.DELETE).expect(403);
    // holding a role with that permission raises the ceiling to it
    await manual(99, MEMBER);
    await remove(SsoRoleHandling.DELETE).expect(200);
  });

  it('answers 404 to a deletion that finds the provider gone, as its choice was not applied', async () => {
    await sso(10, MEMBER);

    const statuses = (await Promise.all([remove(SsoRoleHandling.CONVERT), remove(SsoRoleHandling.DELETE)])).map(
      (response) => response.status,
    );

    expect(statuses.sort()).toEqual([200, 404]);
    expect(recorder.record).toHaveBeenCalledTimes(1);
  });

  it('handles more assignments than PostgreSQL takes parameters', async () => {
    await sso(10, MEMBER);
    await sso(11, MEMBER);
    const [{ id }] = await query('SELECT "id" FROM "user_role" WHERE "userId" = 10');
    const ids = [id, ...Array.from({ length: 70_000 }, (_, index) => 1_000_000 + index)];

    await uow.run(async (scope) => {
      expect(await store.hasEnabledRoleHolder(MEMBER, ids, scope)).toBe(true);
      await store.convertToManualAssignments(ids, scope);
      expect(await store.findManualAssignment(10, MEMBER, scope)).toBeTruthy();
      await store.removeAssignments(ids, scope);
    });

    expect(await assignments()).toEqual(['11:2:sso:5']);
  });

  it('keeps the only administrator as a manual one', async () => {
    await sso(10, ADMIN);
    await sso(10, MEMBER);

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await assignments()).toEqual(['10:1:manual:']);
    expect(auditedRoles()).toEqual({ handling: 'delete', affectedUsers: 1, administratorKept: true });
  });

  it('keeps the acting user when several administrators would lose the role at once', async () => {
    await sso(10, ADMIN, 5, '2025-01-01');
    await sso(11, ADMIN, 5, '2026-01-01');
    actor = { id: 11, effectivePermissions: EVERYTHING };

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await assignments()).toEqual(['11:1:manual:']);
  });

  it('else keeps the enabled administrator with the oldest assignment', async () => {
    await sso(10, ADMIN, 5, '2024-01-01');
    await sso(11, ADMIN, 5, '2026-01-01');
    await sso(12, ADMIN, 5, '2025-01-01');
    await query('UPDATE "user" SET "isDisabled" = true WHERE "id" = 10');

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await assignments()).toEqual(['12:1:manual:']);
  });

  it('keeps nobody when another enabled administrator remains', async () => {
    await sso(10, ADMIN);
    await manual(11, ADMIN);

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await assignments()).toEqual(['11:1:manual:']);
  });

  it('deletes the role of the acting user too when another enabled administrator remains', async () => {
    await sso(10, ADMIN);
    await sso(11, ADMIN, 9);
    actor = { id: 10, effectivePermissions: EVERYTHING };

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await assignments()).toEqual(['11:1:sso:9']);
  });

  it('keeps nobody when an administrator also holds the role manually', async () => {
    await sso(10, ADMIN);
    await manual(10, ADMIN);

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await assignments()).toEqual(['10:1:manual:']);
    expect(auditedRoles()).toMatchObject({ administratorKept: false });
  });

  it.each([
    ['disabled', '"isDisabled" = true'],
    ['deleted', '"deletedAt" = now()'],
  ])('neither relies on nor keeps a %s administrator', async (_name, state) => {
    await manual(12, ADMIN);
    await sso(10, ADMIN, 5, '2024-01-01');
    await sso(11, ADMIN, 5, '2025-01-01');
    await query(`UPDATE "user" SET ${state} WHERE "id" IN (10, 12)`);

    await remove(SsoRoleHandling.DELETE).expect(200);

    expect(await assignments()).toEqual(['11:1:manual:', '12:1:manual:']);
  });

  it('rolls everything back when the audit event cannot be recorded', async () => {
    await sso(10, MEMBER);
    recorder.record.mockRejectedValueOnce(new Error('audit unavailable'));

    await remove(SsoRoleHandling.DELETE).expect(500);

    expect(await providerIds()).toEqual([5, 9]);
    expect(await assignments()).toEqual(['10:2:sso:5']);
    expect(permissionsChanged).not.toHaveBeenCalled();
  });

  it('rolls everything back when the role handling fails', async () => {
    await sso(10, ADMIN);
    await sso(11, MEMBER);
    const failure = jest.spyOn(store, 'removeAssignments').mockRejectedValueOnce(new Error('database gone'));

    await remove(SsoRoleHandling.DELETE).expect(500);
    failure.mockRestore();

    expect(await providerIds()).toEqual([5, 9]);
    expect(await assignments()).toEqual(['10:1:sso:5', '11:2:sso:5']);
  });

  it.each(Object.values(SsoRoleHandling))('lets a replacement provider grant the role after "%s"', async (handling) => {
    await sso(10, MEMBER);

    await remove(handling).expect(200);
    await query('DELETE FROM "authentication_detail"');
    await link(10, 9);
    await rbac.syncSsoRoles(10, [{ roleKey: 'member' }], SSOProviderType.OIDC, 9);

    expect(await assignments()).toContain('10:2:sso:9');
  });

  /** A promise the test resolves, to hold a transaction open. */
  const gate = () => {
    let open!: () => void;
    const closed = new Promise<void>((resolve) => (open = resolve));
    return { open, closed };
  };
  const settled = async (work: Promise<unknown>) => {
    let done = false;
    void work.then(
      () => (done = true),
      () => (done = true),
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    return done;
  };
  const sync = () => rbac.syncSsoRoles(10, [{ roleKey: 'administrator' }, { roleKey: 'member' }], 'oidc', 5);

  it('makes a sync that starts during the deletion wait and then write nothing', async () => {
    const inside = gate();
    const release = gate();
    const deletion = providers.remove(
      5,
      async () => {
        inside.open();
        await release.closed;
        return null;
      },
      () => ({}) as never,
    );
    await inside.closed;

    const syncing = sync();
    expect(await settled(syncing)).toBe(false);
    release.open();

    await deletion;
    await expect(syncing).resolves.toEqual({ added: [], removed: [], updated: [] });
    expect(await assignments()).toEqual([]);
  });

  it('makes a deletion that starts during a sync wait and then handle what the sync wrote', async () => {
    const written = gate();
    const commit = gate();
    const syncing = uow.run(async (scope) => {
      await store.syncSsoAssignments(10, [{ roleKey: 'member' }], 'oidc', 5, scope);
      written.open();
      await commit.closed;
    });
    await written.closed;

    const deletion = remove(SsoRoleHandling.DELETE).then((response) => response);
    expect(await settled(deletion)).toBe(false);
    commit.open();

    await syncing;
    await expect(deletion).resolves.toMatchObject({ status: 200 });
    expect(await assignments()).toEqual([]);
  });

  it('waits for a revocation of the other administrator and then keeps the last one', async () => {
    await sso(10, ADMIN);
    await manual(11, ADMIN);
    const revoked = gate();
    const commit = gate();
    const revoking = uow.run(async (scope) => {
      expect(await store.isLastAdministrator(11, scope)).toBe(false);
      await store.revokeManualAssignment(11, ADMIN, scope);
      revoked.open();
      await commit.closed;
    });
    await revoked.closed;

    const deletion = remove(SsoRoleHandling.DELETE).then((response) => response);
    expect(await settled(deletion)).toBe(false);
    commit.open();

    await revoking;
    await expect(deletion).resolves.toMatchObject({ status: 200 });
    expect(await assignments()).toEqual(['10:1:manual:']);
  });

  it('"convert" copes with the same role being assigned by hand at that moment', async () => {
    await sso(10, MEMBER);
    const assigned = gate();
    const commit = gate();
    const assigning = uow.run(async (scope) => {
      await store.addManualAssignment(10, MEMBER, scope);
      assigned.open();
      await commit.closed;
    });
    await assigned.closed;

    const deletion = remove(SsoRoleHandling.CONVERT).then((response) => response);
    expect(await settled(deletion)).toBe(false);
    commit.open();

    await assigning;
    await expect(deletion).resolves.toMatchObject({ status: 200 });
    expect(await assignments()).toEqual(['10:2:manual:']);
  });

  it('"convert" skips a role that is being deleted at that moment', async () => {
    await sso(10, MEMBER);
    await sso(11, ADMIN);
    const deleted = gate();
    const commit = gate();
    const deletingRole = uow.run(async (scope) => {
      await store.deleteRole(MEMBER, scope);
      deleted.open();
      await commit.closed;
    });
    await deleted.closed;

    const deletion = remove(SsoRoleHandling.CONVERT).then((response) => response);
    expect(await settled(deletion)).toBe(false);
    commit.open();

    await deletingRole;
    await expect(deletion).resolves.toMatchObject({ status: 200 });
    expect(await assignments()).toEqual(['11:1:manual:']);
  });

  it('makes an update that starts during the deletion wait and then find nothing', async () => {
    const inside = gate();
    const release = gate();
    const deletion = providers.remove(
      5,
      async () => {
        inside.open();
        await release.closed;
        return true;
      },
      () => ({}) as never,
    );
    await inside.closed;

    // changes nothing, so that only the lock on the provider can make it wait
    const updating = providers.update(
      5,
      () => ({}),
      () => null,
    );
    expect(await settled(updating)).toBe(false);
    release.open();

    await expect(deletion).resolves.toBe(true);
    await expect(updating).resolves.toBeNull();
  });
});
