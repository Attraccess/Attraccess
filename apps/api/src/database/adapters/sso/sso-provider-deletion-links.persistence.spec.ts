import { AuthenticationType, SSOProviderType } from '@attraccess/application-models';
import { AuthenticationDetail } from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';
import type { AuditRecorder } from '../../../audit/recorder/audit-event';
import { SSOProviderNotFoundException } from '../../../users-and-auth/auth/sso/errors';
import { TypeOrmCredentialStore } from '../auth/typeorm-credential.store';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TransactionContextResolver } from '../transaction-context';
import { TypeOrmSsoProviderStore } from './typeorm-sso-provider-store';

jest.setTimeout(60_000);

// ATT-1852: a first sign-in or an account linking at the moment of a deletion must not leave a dead link behind.
describe('Linking accounts to an SSO provider that is being deleted (real PostgreSQL)', () => {
  let fixture: PostgresDatabaseFixture;
  let source: DataSource;
  let providers: TypeOrmSsoProviderStore;
  let credentials: TypeOrmCredentialStore;
  let uow: ReturnType<typeof unitOfWorkFor>;

  const link = {
    type: AuthenticationType.SSO,
    providerType: SSOProviderType.OIDC,
    providerId: 5,
    subject: 's',
  } as const;
  const linkedUsers = () =>
    source.query('SELECT "userId" FROM "authentication_detail" WHERE "providerId" = 5 ORDER BY 1');
  const removal = (release: Parameters<TypeOrmSsoProviderStore['remove']>[1]) =>
    providers.remove(5, release, () => ({ domain: 'sso', action: 'provider_deleted' }) as never);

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

  beforeAll(async () => {
    fixture = await PostgresDatabaseFixture.create();
    source = await fixture.open();
    uow = unitOfWorkFor(source);
    credentials = new TypeOrmCredentialStore(
      source.getRepository(AuthenticationDetail),
      new TransactionContextResolver(source, uow),
    );
    providers = new TypeOrmSsoProviderStore(source, {
      record: async () => ({ status: 'recorded' }),
    } as unknown as AuditRecorder);
  });

  afterAll(async () => {
    await fixture.close();
  });

  beforeEach(async () => {
    for (const table of ['authentication_detail', 'user', 'sso_provider']) await source.query(`DELETE FROM "${table}"`);
    await source.query(`INSERT INTO "user" ("id", "username", "email") VALUES (11,'b','b@example.test')`);
    await source.query(`INSERT INTO "sso_provider" ("id", "name", "type") VALUES (5,'Five','OIDC')`);
  });

  it('refuses a link that arrives during the deletion', async () => {
    const inside = gate();
    const release = gate();
    const deletion = removal(async () => {
      inside.open();
      await release.closed;
      return null;
    });
    await inside.closed;
    const linking = credentials.add(11, link);
    const refused = expect(linking).rejects.toThrow(SSOProviderNotFoundException);
    expect(await settled(linking)).toBe(false);

    release.open();

    await deletion;
    await refused;
    expect(await linkedUsers()).toEqual([]);
  });

  it('lets a link that is being written finish first, so the deletion sees it', async () => {
    const written = gate();
    const commit = gate();
    const linking = uow.run(async (context) => {
      await credentials.add(11, link, context);
      written.open();
      await commit.closed;
    });
    await written.closed;
    let seen: unknown;
    const deletion = removal(async (_provider, context) => {
      seen = await linkedUsers();
      await credentials.removeSsoByProvider(SSOProviderType.OIDC, 5, context);
      return null;
    });
    expect(await settled(deletion)).toBe(false);

    commit.open();

    await linking;
    await deletion;
    expect(seen).toEqual([{ userId: 11 }]);
    expect(await linkedUsers()).toEqual([]);
  });
});
