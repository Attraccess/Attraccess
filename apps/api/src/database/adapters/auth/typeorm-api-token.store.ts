import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  ApiTokenChanges,
  ApiTokenListQuery,
  ApiTokenPage,
  ApiTokenRecord,
  ApiTokenSortField,
  NewApiToken,
} from '@attraccess/application-models';
import { ApiToken, ApiTokenPermission } from '@attraccess/database-entities';
import { EntityManager, ILike, IsNull, Repository } from 'typeorm';
import { ScopedUnitOfWork, UNIT_OF_WORK } from '../../unit-of-work';
import { applyListSort, type ListSortColumns } from '../list-sort';
import type { ApiTokenStore } from '../../../users-and-auth/auth/api-token/api-token.port';

export function toApiTokenRecord(token: ApiToken): ApiTokenRecord {
  return {
    id: token.id,
    userId: token.userId,
    name: token.name,
    createdAt: token.createdAt,
    lastUsedAt: token.lastUsedAt,
    expiresAt: token.expiresAt,
    revokedAt: token.revokedAt,
    permissionKeys: (token.apiTokenPermissions ?? []).map(({ permissionKey }) => permissionKey),
  };
}

/** `%` and `_` in a search term match themselves, not any text. */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** The SQL of each sortable token field; `name` is the lower-cased name the listing selects. */
const API_TOKEN_SORT_COLUMNS: ListSortColumns<ApiTokenSortField> = {
  name: 'token_name_sort',
  createdAt: 'token.createdAt',
  lastUsedAt: { expression: 'token.lastUsedAt', nullable: true },
  expiresAt: { expression: 'token.expiresAt', nullable: true },
};

async function replacePermissions(
  manager: EntityManager,
  apiTokenId: number,
  permissionKeys: string[],
): Promise<ApiTokenPermission[]> {
  const permissions = manager.getRepository(ApiTokenPermission);
  return permissions.save(
    [...new Set(permissionKeys)].map((permissionKey) => permissions.create({ apiTokenId, permissionKey })),
  );
}

@Injectable()
export class TypeOrmApiTokenStore implements ApiTokenStore {
  constructor(
    @InjectRepository(ApiToken) private readonly tokens: Repository<ApiToken>,
    @Inject(UNIT_OF_WORK) private readonly unitOfWork: ScopedUnitOfWork<EntityManager>,
  ) {}

  async listActive(userId: number, query: ApiTokenListQuery): Promise<ApiTokenPage> {
    const { page, limit } = query;
    const search = query.search?.trim();
    const builder = this.tokens
      .createQueryBuilder('token')
      .setFindOptions({
        where: { userId, revokedAt: IsNull(), ...(search ? { name: ILike(`%${escapeLike(search)}%`) } : {}) },
        relations: { apiTokenPermissions: true },
      })
      .addSelect('LOWER(token.name)', 'token_name_sort');
    // The requested order (empty values last, the id breaking ties), else the newest first.
    if (!applyListSort(builder, query, API_TOKEN_SORT_COLUMNS, 'token.id')) {
      builder.orderBy('token.createdAt', 'DESC').addOrderBy('token.id', 'DESC');
    }
    const [rows, total] = await builder
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { data: rows.map(toApiTokenRecord), total };
  }

  create(token: NewApiToken): Promise<ApiTokenRecord> {
    return this.unitOfWork.run(async (scope) => {
      const manager = this.unitOfWork.handleOf(scope);
      const tokens = manager.getRepository(ApiToken);
      const saved = await tokens.save(
        tokens.create({
          userId: token.userId,
          name: token.name,
          tokenHash: token.tokenHash,
          expiresAt: token.expiresAt,
          lastUsedAt: null,
          revokedAt: null,
        }),
      );
      saved.apiTokenPermissions = await replacePermissions(manager, saved.id, token.permissionKeys);
      return toApiTokenRecord(saved);
    });
  }

  async findActiveOwned(userId: number, tokenId: number): Promise<ApiTokenRecord | null> {
    const token = await this.tokens.findOne({
      where: { id: tokenId, userId, revokedAt: IsNull() },
      relations: { apiTokenPermissions: true },
    });
    return token ? toApiTokenRecord(token) : null;
  }

  async findByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
    const token = await this.tokens.findOne({ where: { tokenHash }, relations: { apiTokenPermissions: true } });
    return token ? toApiTokenRecord(token) : null;
  }

  update(tokenId: number, changes: ApiTokenChanges): Promise<ApiTokenRecord | null> {
    return this.unitOfWork.run(async (scope) => {
      const manager = this.unitOfWork.handleOf(scope);
      const tokens = manager.getRepository(ApiToken);
      const token = await tokens.findOne({ where: { id: tokenId }, relations: { apiTokenPermissions: true } });
      if (!token) return null;
      if (changes.name !== undefined) token.name = changes.name;
      if (changes.permissionKeys !== undefined) {
        await manager.getRepository(ApiTokenPermission).delete({ apiTokenId: token.id });
        token.apiTokenPermissions = await replacePermissions(manager, token.id, changes.permissionKeys);
      }
      if (changes.expiresAt !== undefined) token.expiresAt = changes.expiresAt;
      return toApiTokenRecord(await tokens.save(token));
    });
  }

  async revoke(tokenId: number, revokedAt: Date): Promise<void> {
    await this.tokens.update(tokenId, { revokedAt });
  }

  async touchLastUsed(tokenId: number, usedAt: Date): Promise<boolean> {
    const result = await this.tokens
      .createQueryBuilder()
      .update(ApiToken)
      .set({ lastUsedAt: usedAt })
      .where('id = :id', { id: tokenId })
      .andWhere('"revokedAt" IS NULL')
      .andWhere('("expiresAt" IS NULL OR "expiresAt" > :now)', { now: usedAt })
      .execute();
    return result.affected === 1;
  }
}
