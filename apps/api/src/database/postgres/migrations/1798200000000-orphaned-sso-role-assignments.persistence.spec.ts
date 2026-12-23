import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { OrphanedSsoRoleAssignments1798200000000 } from './1798200000000-orphaned-sso-role-assignments';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

describe('OrphanedSsoRoleAssignments1798200000000 (persistence)', () => {
  let source: DataSource;
  const migration = new OrphanedSsoRoleAssignments1798200000000();

  const up = async () => {
    const runner = source.createQueryRunner();
    try {
      await migration.up(runner);
    } finally {
      await runner.release();
    }
  };
  const assign = (userId: number, roleId: number, type: string | null, providerId: number | null) =>
    source.query(
      `INSERT INTO "user_role" ("userId", "roleId", "source", "ssoProviderType", "ssoProviderId", "externalValue")
       VALUES ($1, $2, 'sso', $3, $4, 'group')`,
      [userId, roleId, type, providerId],
    );
  const manual = (userId: number, roleId: number) =>
    source.query(`INSERT INTO "user_role" ("userId", "roleId", "source") VALUES ($1, $2, 'manual')`, [userId, roleId]);
  const rows = () =>
    source.query(
      `SELECT "userId", "roleId", "source", "ssoProviderType", "ssoProviderId", "externalValue"
       FROM "user_role" ORDER BY "userId", "roleId", "source"`,
    );
  const asManual = (userId: number, roleId: number) => ({
    userId,
    roleId,
    source: 'manual',
    ssoProviderType: null,
    ssoProviderId: null,
    externalValue: null,
  });
  const asSso = (userId: number, roleId: number, ssoProviderType: string, ssoProviderId: number) => ({
    userId,
    roleId,
    source: 'sso',
    ssoProviderType,
    ssoProviderId,
    externalValue: 'group',
  });
  let roles: number[];

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(OrphanedSsoRoleAssignments1798200000000);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
    await source.query(
      `INSERT INTO "user" ("id", "username", "email") VALUES (10,'a','a@example.test'),(11,'b','b@example.test')`,
    );
    await source.query(`INSERT INTO "sso_provider" ("id", "name", "type") VALUES (1,'O','OIDC'),(2,'S','SAML')`);
    roles = (await source.query('SELECT "id" FROM "role" ORDER BY "id" LIMIT 4')).map((r: { id: number }) => r.id);
  });

  afterEach(async () => {
    await closeTestDataSource(source);
  });

  it('turns leftovers into manual roles, drops duplicates and leaves existing providers alone', async () => {
    const [a, b, c, d] = roles;
    await assign(10, a, 'oidc', 7); // deleted provider
    await assign(10, b, 'oidc', null); // no provider id
    await assign(10, c, 'saml', 7); // deleted provider, already held manually
    await manual(10, c);
    await assign(10, d, 'saml', 1); // the id belongs to a provider of another type
    await assign(11, a, 'oidc', 1); // live, stored with another spelling
    await assign(11, b, 'SAML', 2); // live

    await up();

    expect(await rows()).toEqual([
      asManual(10, a),
      asManual(10, b),
      asManual(10, c),
      asManual(10, d),
      asSso(11, a, 'oidc', 1),
      asSso(11, b, 'SAML', 2),
    ]);
  });

  it('changes nothing on a clean database', async () => {
    await assign(11, roles[0], 'oidc', 1);
    await manual(10, roles[0]);

    await up();

    expect(await rows()).toEqual([asManual(10, roles[0]), asSso(11, roles[0], 'oidc', 1)]);
  });
});
