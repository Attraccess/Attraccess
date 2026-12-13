import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UserPermissionsChangedEvent } from '../../users-and-auth/rbac/events/user-permissions-changed.event';
import { ResourceChangedEvent } from '../events/resource-changed.event';
import { ResourceGroupIntroducerChangedEvent } from '../groups/introducers/events/resource-group-introducer-changed.event';
import { ResourceGroupIntroductionChangedEvent } from '../groups/introductions/events/resource-group-introduction-changed.event';
import { ResourceIntroducerChangedEvent } from '../introducers/events/resource-introducer-changed.event';
import { ResourceIntroductionChangedEvent } from '../introductions/events/resource-introduction-changed.event';
import { ResourceActivityVisibilityService } from '../usage/authorization/resource-activity-visibility.service';
import {
  ResourceSessionStartedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../usage/events/resource-usage.events';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';

/**
 * How long an answer about one viewer and one machine is reused. Local changes to introductions, introducers,
 * machines and permissions drop the affected answers at once; the window bounds what no event announces (visibility
 * settings, group membership, changes on another API instance).
 */
export const AUDIENCE_TTL_MS = 10_000;
/** Answers kept at most; past it expired answers go first, then the oldest. */
export const AUDIENCE_MAX_ENTRIES = 5_000;

type Answer = { userId: number; resourceId: number; until: number; allowed: Promise<boolean> };
/** The viewers of one machine asked about in the same turn of the event loop, answered together. */
type Batch = { viewers: Map<string, AuthenticatedUser>; audience: Promise<Set<string>> };

/**
 * Whether a viewer may hear about status changes of a machine: they may see activity on it and it is in their machine
 * list. Checked for every event, but answered from a short-lived cache, and the misses of one event (every connected
 * viewer of a machine) are answered together: one supervision-mode read and one list-visibility query per machine,
 * not per viewer.
 */
@Injectable()
export class ResourcesStatusAudienceService {
  private readonly answers = new Map<string, Answer>();
  private readonly batches = new Map<number, Batch>();

  constructor(
    private readonly listVisibility: ResourceListVisibilityService,
    private readonly activityVisibility: ResourceActivityVisibilityService,
  ) {}

  allowed(user: AuthenticatedUser, resourceId: number, now = Date.now()): Promise<boolean> {
    const viewer = viewerKey(user);
    const key = `${viewer}:${resourceId}`;
    const cached = this.answers.get(key);
    if (cached && cached.until > now) return cached.allowed;
    const allowed: Promise<boolean> = this.join(resourceId, viewer, user)
      .then((audience) => audience.has(viewer))
      .catch(() => {
        // A failed check is not remembered: the next event asks again.
        if (this.answers.get(key)?.allowed === allowed) this.answers.delete(key);
        return false;
      });
    // Deleting first moves the key to the end, so the insertion order stays the age order.
    this.answers.delete(key);
    this.answers.set(key, { userId: user.id, resourceId, until: now + AUDIENCE_TTL_MS, allowed });
    this.bound(now);
    return allowed;
  }

  @OnEvent(ResourceIntroductionChangedEvent.EVENT_NAME)
  @OnEvent(ResourceGroupIntroductionChangedEvent.EVENT_NAME)
  @OnEvent(ResourceGroupIntroducerChangedEvent.EVENT_NAME)
  onAccessChanged(): void {
    this.answers.clear();
  }

  @OnEvent(ResourceIntroducerChangedEvent.EVENT_NAME)
  onIntroducerChanged({ resourceId, introducerUserId }: ResourceIntroducerChangedEvent): void {
    this.forget((answer) => answer.resourceId === resourceId && answer.userId === introducerUserId);
  }

  /** A changed supervision mode, a deleted machine. */
  @OnEvent(ResourceChangedEvent.EVENT_NAME)
  onResourceChanged({ resourceId }: ResourceChangedEvent): void {
    this.forget((answer) => answer.resourceId === resourceId);
  }

  /** A running session puts the machine in its user's list; its start or end may change their answer. */
  @OnEvent(ResourceSessionStartedEvent.EVENT_NAME)
  @OnEvent(ResourceUsageSessionEndedEvent.EVENT_NAME)
  onSessionChanged({ usage }: ResourceSessionStartedEvent | ResourceUsageSessionEndedEvent): void {
    this.forget((answer) => answer.resourceId === usage.resourceId && answer.userId === usage.userId);
  }

  @OnEvent(ResourceUsageSessionTakenOverEvent.EVENT_NAME)
  onTakeover({ resource, previousUser, newUser }: ResourceUsageSessionTakenOverEvent): void {
    const owners = new Set([previousUser?.id, newUser?.id]);
    this.forget((answer) => answer.resourceId === resource.id && owners.has(answer.userId));
  }

  @OnEvent(UserPermissionsChangedEvent.EVENT_NAME)
  onPermissionsChanged({ userId }: UserPermissionsChangedEvent): void {
    if (userId === undefined) this.answers.clear();
    else this.forget((answer) => answer.userId === userId);
  }

  /** Adds the viewer to the machine's open batch, which is answered once the current events are all asked about. */
  private join(resourceId: number, viewer: string, user: AuthenticatedUser): Promise<Set<string>> {
    let batch = this.batches.get(resourceId);
    if (!batch) {
      const viewers = new Map<string, AuthenticatedUser>();
      const audience = new Promise<void>((resolve) => setImmediate(resolve)).then(() => {
        this.batches.delete(resourceId);
        return this.audienceOf(viewers, resourceId);
      });
      batch = { viewers, audience };
      this.batches.set(resourceId, batch);
    }
    batch.viewers.set(viewer, user);
    return batch.audience;
  }

  /** The viewers who may hear about the machine. Activity first: it is mostly cached and `none` needs no list query. */
  private async audienceOf(viewers: Map<string, AuthenticatedUser>, resourceId: number): Promise<Set<string>> {
    const entries = [...viewers];
    const access = await this.activityVisibility.resolveViewers(
      entries.map(([, user]) => user),
      resourceId,
    );
    const candidates = entries.filter((_, index) => access[index] !== 'none');
    if (candidates.length === 0) return new Set();
    const visible = await this.listVisibility.canSeeAll(
      candidates.map(([, user]) => user),
      resourceId,
    );
    return new Set(candidates.filter((_, index) => visible[index]).map(([viewer]) => viewer));
  }

  private forget(predicate: (answer: Answer) => boolean): void {
    for (const [key, answer] of this.answers) if (predicate(answer)) this.answers.delete(key);
  }

  /** Expired answers go first; if that is not enough, the oldest, so a burst never empties the whole cache. */
  private bound(now: number): void {
    if (this.answers.size <= AUDIENCE_MAX_ENTRIES) return;
    this.forget((answer) => answer.until <= now);
    for (const key of this.answers.keys()) {
      if (this.answers.size <= AUDIENCE_MAX_ENTRIES) break;
      this.answers.delete(key);
    }
  }
}

/** The viewer as far as the rules can tell them apart: an API token may carry fewer permissions than its owner. */
function viewerKey(user: AuthenticatedUser): string {
  const permissions = user.effectivePermissions;
  const flags = ['resources.read', 'resources.update', 'resources.access.manage']
    .map((permission) => (permissions?.has(permission) ? '1' : '0'))
    .join('');
  return `${user.id}:${flags}`;
}
