import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ResourceHealthService } from '../health/resource-health.service';
import { ResourceMaintenanceService } from '../maintenances/maintenance.service';
import { ResourceUsageService } from '../usage/sessions/resource-usage.service';
import { ResourceActivityVisibilityService } from '../usage/authorization/resource-activity-visibility.service';
import { deriveResourceStatus } from './resource-status';
import type { ResourceStatusDto } from './dtos/resource-status.dto';

/** A resource's status as one viewer may see it. */
@Injectable()
export class ResourceStatusService {
  constructor(
    private readonly health: ResourceHealthService,
    private readonly maintenance: ResourceMaintenanceService,
    private readonly usage: ResourceUsageService,
    private readonly activityVisibility: ResourceActivityVisibilityService,
  ) {}

  /**
   * Maintenance and health are not activity data, so they show to every viewer who may see the resource. Whether
   * it is free or in use follows the activity rule of `usage/active`: a viewer without activity access only learns
   * that their own session runs; otherwise the status is hidden (`null`), never a guessed `free`.
   */
  async getStatus(user: AuthenticatedUser, resourceId: number): Promise<ResourceStatusDto> {
    // The health summary answers 404 for a resource that does not exist.
    const { isHealthy } = await this.health.getSummary(resourceId);
    const [inMaintenance, overview, access] = await Promise.all([
      this.maintenance.hasActiveMaintenance(resourceId),
      this.usage.getActiveSessionOverview(resourceId, user.id),
      this.activityVisibility.resolve(user, resourceId),
    ]);
    const { activeSessionCount, maxParallelSessions } = overview;
    const status = deriveResourceStatus({ inMaintenance, outOfOrder: !isHealthy, activeSessionCount });

    if (access !== 'none' || status === 'maintenance' || status === 'out_of_order') {
      return {
        resourceId,
        status,
        activeSessionCount: access === 'none' ? null : activeSessionCount,
        maxParallelSessions,
      };
    }
    const ownSessionRuns = overview.usages.some((session) => session.userId === user.id);
    return { resourceId, status: ownSessionRuns ? 'in_use' : null, activeSessionCount: null, maxParallelSessions };
  }
}
