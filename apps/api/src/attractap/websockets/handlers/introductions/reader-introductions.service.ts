import { Inject, Injectable } from '@nestjs/common';
import { MessagingService } from '../../../../messaging/messaging.service';
import { ResourceGroupsIntroducersService } from '../../../../resources/groups/introducers/resourceGroups.introducers.service';
import { ResourceGroupsIntroductionsService } from '../../../../resources/groups/introductions/resourceGroups.introductions.service';
import { ResourceGroupsService } from '../../../../resources/groups/resourceGroups.service';
import { ResourceIntroducersService } from '../../../../resources/introducers/resourceIntroducers.service';
import { ResourceIntroductionsService } from '../../../../resources/introductions/resouceIntroductions.service';
import {
  MASS_INTRODUCTION_TARGET_STORE,
  type MassIntroductionTargetStore,
} from '../../../../resources/mass-introductions/mass-introduction-target-store.port';
import { ResourceRetrainingService } from '../../../../resources/retraining/resourceRetraining.service';
import { ReaderTimeZoneService } from '../../reader-time-zone.service';

/** The reader shows two lines of names and "+N"; more would only cost its memory. */
export const MAX_LISTED_RECEIVERS = 8;
export const MAX_LISTED_GROUPS = 8;

export interface ReaderUser {
  id: number;
  effectivePermissions: Set<string>;
}

/** What somebody who is not introduced can do about it at the reader. */
export interface ReaderIntroductionRequest {
  /** `nobody`: the machine has no introducer. `denied`: this person may not see the machine or its introducers. */
  state: 'allowed' | 'nobody' | 'denied';
  receivers?: string[];
  receiverCount?: number;
  requestedAt?: string;
  requestedAtUtcOffsetMinutes?: number;
}

/** Present only for somebody who may introduce people to the machine. */
export interface ReaderIntroductionManagement {
  /** The machine's groups this person may introduce people to as a whole. */
  groups: { id: number; name: string; resourceCount: number }[];
}

export type KnownGroups = Map<number, Promise<ReaderIntroductionManagement['groups'][number] | null>>;

export type IntroductionTarget = { resourceId: number; groupId?: number };

/** The rules behind the introduction actions of a reader; they are those of the web routes. */
@Injectable()
export class ReaderIntroductionsService {
  @Inject(MessagingService)
  private messaging: MessagingService;

  @Inject(ResourceIntroducersService)
  private resourceIntroducers: ResourceIntroducersService;

  @Inject(ResourceGroupsIntroducersService)
  private groupIntroducers: ResourceGroupsIntroducersService;

  @Inject(ResourceGroupsService)
  private resourceGroups: ResourceGroupsService;

  @Inject(ResourceIntroductionsService)
  private resourceIntroductions: ResourceIntroductionsService;

  @Inject(ResourceGroupsIntroductionsService)
  private groupIntroductions: ResourceGroupsIntroductionsService;

  @Inject(ResourceRetrainingService)
  private retraining: ResourceRetrainingService;

  @Inject(MASS_INTRODUCTION_TARGET_STORE)
  private targets: MassIntroductionTargetStore;

  @Inject(ReaderTimeZoneService)
  private readerTimeZone: ReaderTimeZoneService;

  /** `visible` is the server's rule, not the person's own filters: a machine they hid themselves stays available. */
  public async requestInfo(
    readerId: number,
    user: ReaderUser,
    resourceId: number,
    visible: boolean,
  ): Promise<ReaderIntroductionRequest> {
    if (!visible || !user.effectivePermissions.has('resources.read')) return { state: 'denied' };
    const receivers = await this.messaging.introductionReceivers(resourceId, user.id);
    if (receivers.length === 0) return { state: 'nobody' };
    const requestedAt = await this.messaging.lastIntroductionRequestAt(
      resourceId,
      user.id,
      receivers.map(({ userId }) => userId),
    );
    return {
      state: 'allowed',
      receivers: receivers.slice(0, MAX_LISTED_RECEIVERS).map(({ displayName }) => displayName),
      receiverCount: receivers.length,
      ...(requestedAt ? this.requestedAt(readerId, requestedAt) : {}),
    };
  }

  /** The moment with the offset the reader needs to show it as local time. */
  public requestedAt(readerId: number, at: Date) {
    return {
      requestedAt: at.toISOString(),
      requestedAtUtcOffsetMinutes: this.readerTimeZone.readerUtcOffsetMinutes(readerId, at),
    };
  }

  /** `known` keeps the groups already looked up for this person: the machines of a reader often share theirs. */
  public async managementInfo(
    user: ReaderUser,
    resourceId: number,
    known: KnownGroups = new Map(),
  ): Promise<ReaderIntroductionManagement | null> {
    if (!(await this.mayIntroduce(user, { resourceId }))) return null;
    const groups = await Promise.all(
      (await this.resourceGroups.getGroupsOfResource(resourceId)).map(({ id, name }) => {
        let group = known.get(id);
        if (!group) known.set(id, (group = this.permittedGroup(user, resourceId, id, name)));
        return group;
      }),
    );
    return { groups: groups.filter((group) => group !== null).slice(0, MAX_LISTED_GROUPS) };
  }

  private async permittedGroup(user: ReaderUser, resourceId: number, id: number, name: string) {
    if (!(await this.mayIntroduce(user, { resourceId, groupId: id }))) return null;
    return { id, name, resourceCount: (await this.targets.resourceIdsOfGroup(id)).length };
  }

  /** Who may introduce on the web: an introducer of the target, or somebody who manages access everywhere. */
  public async mayIntroduce(user: ReaderUser, { resourceId, groupId }: IntroductionTarget): Promise<boolean> {
    if (user.effectivePermissions.has('resources.access.manage')) return true;
    return groupId === undefined
      ? this.resourceIntroducers.isIntroducer(resourceId, user.id, true)
      : this.groupIntroducers.isIntroducer({ groupId, userId: user.id });
  }

  public async isGroupOfResource(groupId: number, resourceId: number): Promise<boolean> {
    return (await this.resourceGroups.getGroupsOfResource(resourceId)).some(({ id }) => id === groupId);
  }

  /** Introduced with nothing left to do. Whoever is due for retraining needs a new introduction. */
  public async isIntroduced(userId: number, { resourceId, groupId }: IntroductionTarget): Promise<boolean> {
    // An own introduction counts whatever a group asks for.
    if (groupId === undefined && (await this.retraining.hasCurrentResourceIntroduction(resourceId, userId)))
      return true;
    const { hasIntroduction, isDue } =
      groupId === undefined
        ? await this.retraining.getResourceRetrainingStatus(resourceId, userId)
        : await this.retraining.getGroupRetrainingStatus(groupId, userId);
    return hasIntroduction && !isDue;
  }

  /** The grant of the web, on behalf of the introducer. */
  public async grant(introducerUserId: number, userId: number, { resourceId, groupId }: IntroductionTarget) {
    const options = { performedByUserId: introducerUserId, authenticationMethod: 'session' as const };
    if (groupId === undefined) await this.resourceIntroductions.grant(resourceId, userId, undefined, options);
    else await this.groupIntroductions.grant(groupId, userId, undefined, options);
  }
}
