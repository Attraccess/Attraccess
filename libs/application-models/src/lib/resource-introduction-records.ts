import type { ResourceIntroducerType } from './resourceIntroducer';
import type { ResourceActorUser, ResourceNotificationRecipient } from './resource-actor-user';
import type { IntroductionHistoryAction } from './resourceIntroductionHistoryItem';

/** A resource group: a set of resources that share introductions, introducers and retraining rules. */
export interface ResourceGroupRecord {
  id: number;
  name: string;
  description: string | null;
  retrainingMaxAgeDays: number | null;
  retrainingMaxInactivityDays: number | null;
  retrainingBlocksAccess: boolean;
  isHidden: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** One grant or revocation of an introduction. */
export interface IntroductionHistoryRecord {
  id: number;
  introductionId: number;
  action: IntroductionHistoryAction;
  performedByUserId: number;
  comment: string | null;
  createdAt: Date;
  performedByUser?: ResourceActorUser | null;
}

/** A resource or resource group, reduced to what a list of introductions shows. */
export interface IntroductionTargetName {
  id: number;
  name: string;
}

/** One introduction of a user, seen from the user: what it is for, and its latest grant or revocation. */
export interface UserIntroductionRecord {
  id: number;
  /** Exactly one of `resource` and `resourceGroup` is set. */
  resource: IntroductionTargetName | null;
  /** With the resources that are in the group now, which are the ones the introduction covers. */
  resourceGroup: (IntroductionTargetName & { resources: IntroductionTargetName[] }) | null;
  /** The latest history item, or null for an introduction without history (which gives no access). */
  latest: Pick<IntroductionHistoryRecord, 'action' | 'comment' | 'createdAt'> | null;
  /** Whether the resource or group demands retraining after some time. */
  hasRetrainingRule: boolean;
  createdAt: Date;
}

/** One introduction of a user as far as access is concerned: its latest grant or revocation, and when it was last granted. */
export interface UserAccessIntroductionRecord {
  id: number;
  /** Exactly one of `resourceId` and `resourceGroupId` is set. */
  resourceId: number | null;
  resourceGroupId: number | null;
  /** The latest history item, or null for an introduction without history (which gives no access). */
  latest: Pick<IntroductionHistoryRecord, 'action' | 'createdAt'> | null;
  /** Where the retraining period starts: the latest grant, or else when the introduction was completed or created. */
  trainedAt: Date;
}

/** The retraining rule of a resource or group, as the access checks read it. */
export interface AccessRetrainingPolicy {
  retrainingMaxAgeDays: number | null;
  retrainingMaxInactivityDays: number | null;
  retrainingBlocksAccess: boolean;
}

/** Everything that decides what one user may use, read in a fixed number of queries. */
export interface UserAccessSnapshot {
  /** Every resource that is not deleted. */
  resources: Array<AccessRetrainingPolicy & { id: number; name: string }>;
  /** Every group, with the ids of its resources that are not deleted. */
  groups: Array<AccessRetrainingPolicy & { id: number; name: string; resourceIds: number[] }>;
  introductions: UserAccessIntroductionRecord[];
  /** When the user last ended a usage, by resource id. */
  lastUsedAt: Map<number, Date>;
  /** Introducer and maintainer grants of the user, on a resource or on a group. */
  grants: Array<{ type: ResourceIntroducerType; resourceId: number | null; resourceGroupId: number | null }>;
}

/** The introduction of one user to a resource or to a resource group. */
export interface IntroductionRecord {
  id: number;
  resourceId: number | null;
  resourceGroupId: number | null;
  receiverUserId: number;
  tutorUserId: number | null;
  completedAt: Date;
  retrainingNotifiedAt: Date | null;
  retrainingRequiredAuditedAt: Date | null;
  createdAt: Date;
  /** Present when the read asked for the people and the history. */
  receiverUser?: ResourceActorUser | null;
  tutorUser?: ResourceActorUser | null;
  history?: IntroductionHistoryRecord[];
  resourceGroup?: ResourceGroupRecord | null;
  /** The receiver as a notification recipient (with address), for retraining reminders. */
  receiver?: ResourceNotificationRecipient | null;
}
