import { Injectable } from '@nestjs/common';
import { ResourceNotFoundException, type AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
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
    // Checked first, so the other reads never run for a resource that does not exist.
    if (!(await this.health.resourceExists(resourceId))) throw new ResourceNotFoundException(resourceId);
    const [outOfOrder, inMaintenance, overview, access] = await Promise.all([
      this.health.isResourceUnhealthy(resourceId),
      this.maintenance.hasActiveMaintenance(resourceId),
      this.usage.getActiveSessionOverview(resourceId, user.id),
      this.activityVisibility.resolve(user, resourceId),
    ]);
    const { activeSessionCount, maxParallelSessions } = overview;
    const status = deriveResourceStatus({ inMaintenance, outOfOrder, activeSessionCount });

    if (access !== 'none' || status === 'maintenance' || status === 'out_of_order') {
      return {
        resourceId,
        status,
        activeSessionCount: access === 'none' ? null : activeSessionCount,
        maxParallelSessions,
      };
    }
    // The only session such a viewer may see is their own.
    const ownSessionRuns = overview.usages.some(
      (session) => this.activityVisibility.viewUsage(session, access, user.id) !== null,
    );
    return { resourceId, status: ownSessionRuns ? 'in_use' : null, activeSessionCount: null, maxParallelSessions };
  }
}
