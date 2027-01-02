import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  AuthenticationType,
  type CredentialRecord,
  type NewCredential,
  type SsoCredentialRecord,
  type SSOProviderType,
} from '@attraccess/application-models';
import { ApiToken, AuthenticationDetail, McpOAuthGrant, Passkey } from '@attraccess/database-entities';
import { In, IsNull, Repository } from 'typeorm';
import type { TransactionContext } from '../../transaction-context';
import { TransactionContextResolver } from '../transaction-context';
import type { CredentialStore, SsoIdentity } from '../../../users-and-auth/auth/credentials/credential-store.port';
import { appendPasswordHistory } from './password-history';
import { lockSsoProviderAgainstDeletion, lockUserSsoLink } from './sso-link-lock';
import { SSOProviderNotFoundException } from '../../../users-and-auth/auth/sso/errors';

/** Advisory lock namespace (first key of the two-key form) for changes of a user's local password. */
const LOCAL_PASSWORD_LOCK = 584_401;

function toCredentialRecord(detail: AuthenticationDetail): CredentialRecord {
  return { id: detail.id, userId: detail.userId, type: detail.type };
}

function toSsoCredentialRecord(detail: AuthenticationDetail): SsoCredentialRecord {
  return {
    ...toCredentialRecord(detail),
    providerType: detail.providerType ?? null,
    providerId: detail.providerId ?? null,
    ssoSubject: detail.ssoSubject ?? null,
  };
}

@Injectable()
export class TypeOrmCredentialStore implements CredentialStore {
  constructor(
    @InjectRepository(AuthenticationDetail) private readonly details: Repository<AuthenticationDetail>,
    private readonly transactions: TransactionContextResolver,
  ) {}

  async findUserIdBySso(providerType: SSOProviderType, providerId: number, subject: string): Promise<number | null> {
    const detail = await this.details.findOne({
      where: { type: AuthenticationType.SSO, providerType, providerId, ssoSubject: subject },
    });
    return detail?.userId ?? null;
  }

  async findSso(userId: number, context?: TransactionContext): Promise<SsoCredentialRecord | null> {
    const detail = await this.transactions
      .manager(context)
      .getRepository(AuthenticationDetail)
      .findOne({ where: { userId, type: AuthenticationType.SSO } });
    return detail ? toSsoCredentialRecord(detail) : null;
  }

  async findSsoUserIds(
    providerType: SSOProviderType,
    providerId: number,
    context?: TransactionContext,
  ): Promise<number[]> {
    const rows = await this.transactions
      .manager(context)
      .getRepository(AuthenticationDetail)
      .createQueryBuilder('detail')
      // soft-deleted users are left out: their credentials are removed when they are deleted
      .innerJoin('detail.user', 'user')
      .select('detail.userId', 'userId')
      .where('detail.type = :type', { type: AuthenticationType.SSO })
      .andWhere('detail.providerId = :providerId', { providerId })
      .andWhere('LOWER(CAST(detail.providerType AS text)) = LOWER(:providerType)', { providerType })
      .orderBy('detail.userId', 'ASC')
      .getRawMany<{ userId: number }>();
    return rows.map((row) => Number(row.userId));
  }

  async removeSsoByProvider(
    providerType: SSOProviderType,
    providerId: number,
    context: TransactionContext,
  ): Promise<void> {
    await this.transactions
      .manager(context)
      .query(
        `DELETE FROM "authentication_detail" WHERE "type" = $1 AND "providerId" = $2 AND LOWER("providerType"::text) = LOWER($3)`,
        [AuthenticationType.SSO, providerId, providerType],
      );
  }

  async removeSsoByUser(userId: number, context: TransactionContext): Promise<void> {
    await this.transactions
      .manager(context)
      .getRepository(AuthenticationDetail)
      .delete({ userId, type: AuthenticationType.SSO });
  }

  async lockSsoProvider(providerId: number, context: TransactionContext): Promise<boolean> {
    return !!(await lockSsoProviderAgainstDeletion(this.transactions.manager(context), providerId));
  }

  async lockSsoLink(userId: number, context: TransactionContext): Promise<void> {
    await lockUserSsoLink(this.transactions.manager(context), userId);
  }

  async updateSsoSubject(credentialId: number, subject: string): Promise<void> {
    await this.details.update(credentialId, { ssoSubject: subject });
  }

  async hasOtherAccess(userId: number): Promise<boolean> {
    const { manager } = this.details;
    const found = await Promise.all([
      manager.getRepository(Passkey).existsBy({ userId }),
      manager.getRepository(ApiToken).existsBy({ userId, revokedAt: IsNull() }),
      manager.getRepository(McpOAuthGrant).existsBy({ userId, revokedAt: IsNull() }),
    ]);
    return found.includes(true);
  }

  async replaceWithSso(userId: number, link: SsoIdentity, context: TransactionContext): Promise<void> {
    const manager = this.transactions.manager(context);
    // The provider first, then the link: the order everybody takes who changes SSO links (sso-link-lock.ts).
    if (!(await lockSsoProviderAgainstDeletion(manager, link.providerId))) throw new SSOProviderNotFoundException();
    await lockUserSsoLink(manager, userId);
    // Queues with password changes and with a second sign-in of the same person.
    await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCAL_PASSWORD_LOCK, userId]);
    await manager
      .getRepository(AuthenticationDetail)
      .delete({ userId, type: In([AuthenticationType.SSO, AuthenticationType.LOCAL_PASSWORD]) });
    await this.add(userId, { type: AuthenticationType.SSO, ...link }, context);
  }

  async findLocalPasswordHash(userId: number): Promise<string | null> {
    const detail = await this.details.findOne({ where: { userId, type: AuthenticationType.LOCAL_PASSWORD } });
    return detail ? (detail.password ?? '') : null;
  }

  async add(userId: number, credential: NewCredential, context?: TransactionContext): Promise<CredentialRecord> {
    const detail = new AuthenticationDetail();
    detail.userId = userId;
    detail.type = credential.type;
    if (credential.type === AuthenticationType.LOCAL_PASSWORD) {
      detail.password = credential.passwordHash;
    } else {
      detail.providerType = credential.providerType;
      detail.providerId = credential.providerId;
      detail.ssoSubject = credential.subject;
      return this.transactions.run(context, async (manager) => {
        if (!(await lockSsoProviderAgainstDeletion(manager, credential.providerId))) {
          throw new SSOProviderNotFoundException();
        }
        return toCredentialRecord(await manager.save(detail));
      });
    }
    return toCredentialRecord(await this.transactions.manager(context).save(detail));
  }

  replaceLocalPassword(
    userId: number,
    passwordHash: string,
    options: { rememberPrevious: number },
    context?: TransactionContext,
  ): Promise<void> {
    return this.transactions.run(context, async (manager) => {
      const details = manager.getRepository(AuthenticationDetail);
      // Two changes of one user's password queue here, so the second archives the hash the first one stored and a
      // first password cannot be created twice.
      await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCAL_PASSWORD_LOCK, userId]);
      const current = await details.findOne({ where: { userId, type: AuthenticationType.LOCAL_PASSWORD } });
      if (!current) {
        const created = new AuthenticationDetail();
        created.userId = userId;
        created.type = AuthenticationType.LOCAL_PASSWORD;
        created.password = passwordHash;
        await details.save(created);
        return;
      }
      if (current.password) await appendPasswordHistory(manager, userId, current.password, options.rememberPrevious);
      current.password = passwordHash;
      await details.save(current);
    });
  }

  async removeLocalPassword(userId: number): Promise<void> {
    await this.details.delete({ userId, type: AuthenticationType.LOCAL_PASSWORD });
  }

  async remove(credentialId: number): Promise<void> {
    await this.details.delete({ id: credentialId });
  }
}
