import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { ResourceActivityVisibilityService } from '../usage/authorization/resource-activity-visibility.service';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';

/** How long an answer about one viewer and one machine is reused. Short, so a revoked introduction takes effect soon. */
export const AUDIENCE_TTL_MS = 5_000;
const MAX_ENTRIES = 5_000;

/**
 * Whether a viewer may hear about status changes of a machine: it is in their machine list and they may see activity
 * on it. Checked for every event, but answered from a short-lived cache, so a busy machine does not cost a database
 * round trip per event and viewer.
 */
@Injectable()
export class ResourcesStatusAudienceService {
  private readonly answers = new Map<string, { until: number; allowed: Promise<boolean> }>();

  constructor(
    private readonly listVisibility: ResourceListVisibilityService,
    private readonly activityVisibility: ResourceActivityVisibilityService,
  ) {}

  allowed(user: AuthenticatedUser, resourceId: number, now = Date.now()): Promise<boolean> {
    const key = `${user.id}:${resourceId}`;
    const cached = this.answers.get(key);
    if (cached && cached.until > now) return cached.allowed;
    if (this.answers.size >= MAX_ENTRIES) this.prune(now);
    const allowed = this.check(user, resourceId).catch(() => {
      this.answers.delete(key);
      return false;
    });
    this.answers.set(key, { until: now + AUDIENCE_TTL_MS, allowed });
    return allowed;
  }

  private async check(user: AuthenticatedUser, resourceId: number): Promise<boolean> {
    if (!(await this.listVisibility.canSee(user, resourceId))) return false;
    return (await this.activityVisibility.resolve(user, resourceId)) !== 'none';
  }

  private prune(now: number): void {
    for (const [key, entry] of this.answers) if (entry.until <= now) this.answers.delete(key);
    if (this.answers.size >= MAX_ENTRIES) this.answers.clear();
  }
}
