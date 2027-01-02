import {
  IntroductionHistoryAction,
  ResourceIntroducerType,
  type UserAccessIntroductionRecord,
  type UserAccessSnapshot,
  type UserIntroductionRecord,
} from '@attraccess/application-models';
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { RbacService } from '../../users-and-auth/rbac/rbac.service';
import { ResourceGroupsService } from '../groups/resourceGroups.service';
import { ResourceRetrainingService, type RetrainingEvaluation } from '../retraining/resourceRetraining.service';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import type { AccessIntroductionDto, UserResourceAccessDto } from './dtos/user-resource-access.dto';
import { RESOURCE_INTRODUCTION_STORE, type ResourceIntroductionStore } from './resource-introduction-store.port';
import { USER_ACCESS_STORE, type UserAccessStore } from './user-access-store.port';

/** A granted or revoked introduction with its retraining evaluation; a revoked one is never evaluated. */
interface EvaluatedIntroduction {
  record: UserAccessIntroductionRecord;
  isGranted: boolean;
  evaluation: RetrainingEvaluation | null;
}

const toDto = ({ record, isGranted, evaluation }: EvaluatedIntroduction): AccessIntroductionDto => ({
  isGranted,
  changedAt: record.latest.createdAt,
  isRetrainingDue: evaluation?.isDue === true,
});

const latestOf = (dates: Array<Date | undefined>): Date | null =>
  dates.reduce<Date | null>((latest, date) => (date && (!latest || date > latest) ? date : latest), null);

/**
 * The resources of the installation seen from one user: what they are introduced to, and what the access checks would
 * answer. Groups the caller may not see are left out, their resources and introductions are not.
 */
@Injectable()
export class UserResourceAccessService {
  constructor(
    @Inject(USER_ACCESS_STORE) private readonly store: UserAccessStore,
    @Inject(RESOURCE_INTRODUCTION_STORE) private readonly introductions: ResourceIntroductionStore,
    private readonly retraining: ResourceRetrainingService,
    private readonly groups: ResourceGroupsService,
    private readonly visibility: ResourceListVisibilityService,
    private readonly rbac: RbacService,
  ) {}

  async getAccess(userId: number, viewer: AuthenticatedUser): Promise<UserResourceAccessDto> {
    await this.assertUserExists(userId);
    const [snapshot, visibleGroupIds, permissions] = await Promise.all([
      this.store.load(userId),
      this.visibleGroupIds(viewer),
      this.rbac.getEffectivePermissions(userId),
    ]);
    const mayUseEveryResource = permissions.has('resources.update');
    const evaluated = this.evaluate(snapshot, new Date());
    const byResource = new Map(evaluated.filter((i) => i.record.resourceId).map((i) => [i.record.resourceId, i]));
    const byGroup = new Map(
      evaluated.filter((i) => i.record.resourceGroupId).map((i) => [i.record.resourceGroupId, i]),
    );
    const groupsOfResource = new Map<number, number[]>();
    for (const group of snapshot.groups) {
      for (const id of group.resourceIds) {
        groupsOfResource.set(id, [...(groupsOfResource.get(id) ?? []), group.id]);
      }
    }

    return {
      mayUseEveryResource,
      groups: snapshot.groups
        .filter(({ id }) => visibleGroupIds.has(id))
        .map(({ id, name }) => ({ id, name, introduction: byGroup.has(id) ? toDto(byGroup.get(id)) : null })),
      resources: snapshot.resources.map(({ id, name }) => {
        const groupIds = groupsOfResource.get(id) ?? [];
        const direct = byResource.get(id);
        const viaGroups = groupIds.flatMap((groupId) => byGroup.get(groupId) ?? []);
        const grants = snapshot.grants.filter(
          (grant) => grant.resourceId === id || groupIds.includes(grant.resourceGroupId),
        );
        // The same paths and the same rule as `getResourceRetrainingStatus`.
        const status = this.retraining.combine([direct, ...viaGroups].flatMap((path) => path?.evaluation ?? []));
        return {
          id,
          name,
          groupIds: groupIds.filter((groupId) => visibleGroupIds.has(groupId)),
          introduction: direct ? toDto(direct) : null,
          groupIntroductions: viaGroups.map((path) => ({
            ...toDto(path),
            groupId: visibleGroupIds.has(path.record.resourceGroupId) ? path.record.resourceGroupId : null,
          })),
          isIntroducer: grants.some(({ type }) => type === ResourceIntroducerType.INTRODUCER),
          isMaintainer: grants.some(({ type }) => type === ResourceIntroducerType.MAINTAINER),
          isRetrainingDue: status.isDue,
          // Resource managers, introducers and maintainers get in without an introduction, as in `canControl`.
          isBlocked: status.isDue && status.blocksAccess && !mayUseEveryResource && grants.length === 0,
        };
      }),
    };
  }

  /** What the user is or was introduced to, resources and groups alike, and whether retraining is due for it. */
  async getIntroductions(
    userId: number,
    viewer: AuthenticatedUser,
  ): Promise<Array<UserIntroductionRecord & { isRetrainingDue: boolean }>> {
    await this.assertUserExists(userId);
    const [listed, snapshot, visibleGroupIds] = await Promise.all([
      this.introductions.listForUser(userId),
      this.store.load(userId),
      this.visibleGroupIds(viewer),
    ]);
    const due = new Set(
      this.evaluate(snapshot, new Date())
        .filter(({ evaluation }) => evaluation?.isDue)
        .map(({ record }) => record.id),
    );
    return listed
      .filter(({ resourceGroup }) => !resourceGroup || visibleGroupIds.has(resourceGroup.id))
      .map((introduction) => ({ ...introduction, isRetrainingDue: due.has(introduction.id) }));
  }

  private async assertUserExists(userId: number): Promise<void> {
    if (!(await this.rbac.userExists(userId))) throw new UserNotFoundException(userId);
  }

  private async visibleGroupIds(viewer: AuthenticatedUser): Promise<Set<number>> {
    const groups = await this.groups.getMany(await this.visibility.groupContext(viewer));
    return new Set(groups.map(({ id }) => id));
  }

  /** Every introduction with a history, evaluated as `ResourceRetrainingService` evaluates a single one. */
  private evaluate(snapshot: UserAccessSnapshot, now: Date): EvaluatedIntroduction[] {
    const resources = new Map(snapshot.resources.map((resource) => [resource.id, resource]));
    const groups = new Map(snapshot.groups.map((group) => [group.id, group]));

    return snapshot.introductions.flatMap((record) => {
      // Introductions to deleted resources have no target here.
      const group = record.resourceGroupId ? groups.get(record.resourceGroupId) : undefined;
      const policy = group ?? resources.get(record.resourceId);
      if (!policy || !record.latest) return [];
      const isGranted = record.latest.action === IntroductionHistoryAction.GRANT;
      const lastUsedAt = latestOf(
        (group ? group.resourceIds : [record.resourceId]).map((id) => snapshot.lastUsedAt.get(id)),
      );
      const evaluation = isGranted ? this.retraining.evaluate(policy, record.trainedAt, lastUsedAt, now) : null;
      return [{ record, isGranted, evaluation }];
    });
  }
}
