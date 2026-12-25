import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Brackets, DataSource, EntityManager } from 'typeorm';
import { Resource, ResourceGroup, ResourceIntroducer, ResourceIntroduction } from '@attraccess/database-entities';
import type {
  ResourceGroupRecord,
  ResourceIntroducerRecord,
  ResourceIntroducerType,
} from '@attraccess/application-models';
import type { ResourcePersistenceContext } from '../../../resources/resource-persistence-context';
import type {
  GroupVisibilityContext,
  NewResourceGroup,
  ResourceGroupDetail,
  ResourceGroupIntroducerStore,
  ResourceGroupPatch,
  ResourceGroupStore,
} from '../../../resources/groups/resource-group-store.port';
import { ScopedUnitOfWork, UNIT_OF_WORK } from '../../unit-of-work';
import { managerFor } from './persistence-context';
import { toGroupRecord } from './introduction-mappers';
import { toIntroducerRecord } from './resource-introducer-store.adapter';
import { findRelations } from '../find-options';
import { VIEWER_PARAMETER, permittedResourceSql } from './permitted-resource-sql';

/**
 * SQL fragment (for use against the `group` query-builder alias) that is true when the user has a currently valid
 * (latest history item = GRANT) introduction to the group. Uses the `:userId` named parameter.
 */
const ACTIVE_INTRODUCTION_EXISTS_SQL = `EXISTS (
    SELECT 1 FROM "resource_introduction" "rin"
    WHERE "rin"."resourceGroupId" = group.id AND "rin"."receiverUserId" = :userId
    AND (
      SELECT "h"."action" FROM "resource_introduction_history_item" "h"
      WHERE "h"."introductionId" = "rin"."id"
      ORDER BY "h"."createdAt" DESC, "h"."id" DESC
      LIMIT 1
    ) = 'grant'
  )`;

@Injectable()
export class TypeOrmResourceGroupStore implements ResourceGroupStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() @Inject(UNIT_OF_WORK) private readonly unitOfWork?: ScopedUnitOfWork<EntityManager>,
  ) {}

  private get groups() {
    return this.dataSource.getRepository(ResourceGroup);
  }

  private visibleGroupsQuery(visibility?: GroupVisibilityContext) {
    const query = this.groups.createQueryBuilder('group');
    if (!visibility || visibility.canUpdateResources) return query;

    const isPartOfGroup = new Brackets((qb) =>
      qb
        .where(
          `EXISTS (SELECT 1 FROM "resource_introducer" "ri" WHERE "ri"."resourceGroupId" = group.id AND "ri"."userId" = :userId)`,
        )
        .orWhere(ACTIVE_INTRODUCTION_EXISTS_SQL),
    );
    query.setParameter('userId', visibility.userId);

    // Hidden groups (ATT-515): only for people who are part of them.
    query.where(
      new Brackets((qb) => qb.where('group.isHidden = :notHidden', { notHidden: false }).orWhere(isPartOfGroup)),
    );
    if (visibility.permittedOnly) {
      // ATT-843: and only groups with a machine the viewer may see, or that the viewer is part of.
      query.andWhere(
        new Brackets((qb) =>
          qb
            .where(
              `EXISTS (
                SELECT 1 FROM "resource_groups_resource_group" "pg"
                JOIN "resource" "pr" ON "pr"."id" = "pg"."resourceId" AND "pr"."deletedAt" IS NULL
                WHERE "pg"."resourceGroupId" = group.id AND ${permittedResourceSql('"pr"."id"')}
              )`,
              { [VIEWER_PARAMETER]: visibility.userId },
            )
            .orWhere(isPartOfGroup),
        ),
      );
    }
    return query;
  }

  async listVisible(visibility?: GroupVisibilityContext): Promise<ResourceGroupRecord[]> {
    return (await this.visibleGroupsQuery(visibility).getMany()).map(toGroupRecord);
  }

  async isVisible(groupId: number, visibility: GroupVisibilityContext): Promise<boolean> {
    return this.visibleGroupsQuery(visibility)
      .andWhere('group.id = :visibleGroupId', { visibleGroupId: groupId })
      .getExists();
  }

  async hasVisibleResources(visibility: GroupVisibilityContext): Promise<boolean> {
    const resources = this.dataSource.getRepository(Resource).createQueryBuilder('resource');
    if (visibility.canUpdateResources) return resources.getExists();

    const visibleGroups = this.visibleGroupsQuery(visibility).select('group.id');
    const query = resources
      .leftJoin('resource.groups', 'resourceGroup')
      .where(
        new Brackets((qb) =>
          qb.where('resourceGroup.id IS NULL').orWhere(`resourceGroup.id IN (${visibleGroups.getQuery()})`),
        ),
      )
      .setParameters(visibleGroups.getParameters());
    if (visibility.permittedOnly) {
      query.andWhere(permittedResourceSql('resource.id'), { [VIEWER_PARAMETER]: visibility.userId });
    }
    return query.getExists();
  }

  async findById(groupId: number, withResources = false): Promise<ResourceGroupDetail | null> {
    const group = await this.groups.findOne({
      where: { id: groupId },
      relations: findRelations(withResources ? ['resources'] : undefined),
    });
    if (!group) return null;
    return {
      ...toGroupRecord(group),
      ...(withResources ? { resources: (group.resources ?? []).map((resource) => ({ id: resource.id })) } : {}),
    };
  }

  async create(group: NewResourceGroup): Promise<ResourceGroupRecord> {
    return toGroupRecord(await this.groups.save(this.groups.create(group)));
  }

  async update(groupId: number, patch: ResourceGroupPatch): Promise<ResourceGroupRecord> {
    const group = await this.groups.findOneByOrFail({ id: groupId });
    return toGroupRecord(await this.groups.save(Object.assign(group, patch)));
  }

  async delete(groupId: number, context?: ResourcePersistenceContext): Promise<number> {
    const result = await managerFor(context, this.dataSource.manager, this.unitOfWork)
      .getRepository(ResourceGroup)
      .delete(groupId);
    return result.affected ?? 0;
  }

  async userIsPartOfGroup(groupId: number, userId: number): Promise<boolean> {
    const introducerCount = await this.dataSource
      .getRepository(ResourceIntroducer)
      .count({ where: { resourceGroupId: groupId, userId } });
    if (introducerCount > 0) {
      return true;
    }

    const activeIntroductions = await this.dataSource.getRepository(ResourceIntroduction).query(
      `SELECT 1 FROM "resource_introduction" "rin"
       WHERE "rin"."resourceGroupId" = $1 AND "rin"."receiverUserId" = $2
       AND (
         SELECT "h"."action" FROM "resource_introduction_history_item" "h"
         WHERE "h"."introductionId" = "rin"."id"
         ORDER BY "h"."createdAt" DESC, "h"."id" DESC
         LIMIT 1
       ) = 'grant'
       LIMIT 1`,
      [groupId, userId],
    );
    return activeIntroductions.length > 0;
  }

  async resourceExists(resourceId: number): Promise<boolean> {
    return (await this.dataSource.getRepository(Resource).findOne({ where: { id: resourceId } })) !== null;
  }

  // Both write only the one membership row: saving the loaded member list would undo a concurrent change of the group.
  async addResource(groupId: number, resourceId: number): Promise<void> {
    await this.groups.findOneByOrFail({ id: groupId });
    await this.dataSource.getRepository(Resource).findOneByOrFail({ id: resourceId });
    await this.dataSource.query(
      `INSERT INTO "resource_groups_resource_group" ("resourceId", "resourceGroupId") VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [resourceId, groupId],
    );
  }

  async removeResource(groupId: number, resourceId: number): Promise<void> {
    await this.groups.findOneByOrFail({ id: groupId });
    await this.dataSource.query(
      `DELETE FROM "resource_groups_resource_group" WHERE "resourceId" = $1 AND "resourceGroupId" = $2`,
      [resourceId, groupId],
    );
  }

  async groupsOfResource(resourceId: number, context?: ResourcePersistenceContext): Promise<ResourceGroupRecord[]> {
    const groups = await managerFor(context, this.dataSource.manager, this.unitOfWork)
      .getRepository(ResourceGroup)
      .find({ where: { resources: { id: resourceId } } });
    return groups.map(toGroupRecord);
  }
}

@Injectable()
export class TypeOrmResourceGroupIntroducerStore implements ResourceGroupIntroducerStore {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private get repository() {
    return this.dataSource.getRepository(ResourceIntroducer);
  }

  async list(groupId: number): Promise<ResourceIntroducerRecord[]> {
    const rows = await this.repository.find({
      where: { resourceGroup: { id: groupId } },
      relations: { user: true },
    });
    return rows.map(toIntroducerRecord);
  }

  async find(groupId: number, userId: number, type: ResourceIntroducerType): Promise<ResourceIntroducerRecord | null> {
    const entity = await this.repository.findOne({
      where: { resourceGroup: { id: groupId }, user: { id: userId }, type },
    });
    return entity ? toIntroducerRecord(entity) : null;
  }

  async insert(groupId: number, userId: number, type: ResourceIntroducerType): Promise<ResourceIntroducerRecord> {
    const saved = await this.repository.save(
      this.repository.create({ resourceGroup: { id: groupId }, user: { id: userId }, type }),
      { reload: true },
    );
    return toIntroducerRecord(saved);
  }

  async remove(grantId: number): Promise<void> {
    await this.repository.delete({ id: grantId });
  }

  async findGroupName(groupId: number): Promise<string | null> {
    const group = await this.dataSource
      .getRepository(ResourceGroup)
      .findOne({ where: { id: groupId }, select: { id: true, name: true } });
    return group?.name ?? null;
  }
}
