import { Inject, Injectable } from '@nestjs/common';
import { ResourceType, SupervisionMode, type ResourceRecord } from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { RESOURCE_STORE, type ResourceStore } from '../../resource-store.port';
import { ResourceMaintenanceService } from '../../maintenances/maintenance.service';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import { UsageAccessCache } from '../authorization/usage-access-cache';
import { USAGE_SESSION_STORE, type UsageSessionStore } from '../usage-session-store.port';

/** One resource of a user's recent history. The record carries no sessions and no introductions. */
export interface RecentlyUsedResource {
  resource: ResourceRecord;
  lastUsedAt: Date;
  /** The start area of the resource page would offer this user a solo start right now. */
  canStart: boolean;
  /** The user has a running session of their own on the machine. */
  inUseByMe: boolean;
}

const MIN_PAGE_SIZE = 10;

/**
 * The resources a user used last (ATT-1292), for the dashboard: newest use first, one entry per resource, only
 * resources the viewer may see in the resource overview. History is read in pages until `limit` visible resources
 * are found, so resources the viewer lost sight of are replaced from older history.
 */
@Injectable()
export class RecentlyUsedResourcesService {
  constructor(
    @Inject(USAGE_SESSION_STORE) private readonly sessions: UsageSessionStore,
    @Inject(RESOURCE_STORE) private readonly resources: ResourceStore,
    private readonly listVisibility: ResourceListVisibilityService,
    private readonly access: UsageAccessCache,
    private readonly maintenance: ResourceMaintenanceService,
  ) {}

  async list(user: AuthenticatedUser, limit: number): Promise<RecentlyUsedResource[]> {
    const found: { resource: ResourceRecord; lastUsedAt: Date }[] = [];
    const seen = new Set<number>();
    // Each round reads twice as much history: a viewer who lost sight of many resources needs few rounds.
    for (let offset = 0, pageSize = Math.max(limit, MIN_PAGE_SIZE); found.length < limit; pageSize *= 2) {
      const page = await this.sessions.findRecentlyUsedResourceIds(user.id, pageSize, offset);
      offset += page.length;
      // A use in between can move a resource up from a later page: it is listed once.
      const fresh = page.filter((entry) => !seen.has(entry.resourceId));
      fresh.forEach((entry) => seen.add(entry.resourceId));
      const visible = new Set(
        await this.listVisibility.filterVisible(
          user,
          fresh.map((entry) => entry.resourceId),
        ),
      );
      const kept = fresh.filter((entry) => visible.has(entry.resourceId));
      const records = new Map((await this.load(kept.map((entry) => entry.resourceId))).map((r) => [r.id, r]));
      // A deleted resource has no record any more: the next one takes its place.
      for (const entry of kept) {
        const resource = records.get(entry.resourceId);
        if (resource && found.length < limit) found.push({ resource, lastUsedAt: entry.lastUsedAt });
      }
      if (page.length < pageSize) break;
    }
    return this.withStartHints(user, found);
  }

  /**
   * The resources with their groups, as the resource list returns them: no sessions and no introductions, which
   * follow other rules and would mean reading every session the resource ever had.
   */
  private async load(ids: number[]): Promise<ResourceRecord[]> {
    if (ids.length === 0) return [];
    return (await this.resources.list({ ids, page: 1, limit: ids.length })).data;
  }

  /**
   * `canStart` mirrors the start area of the resource page: a machine, a solo start the user may make, no supervision
   * requirement, no maintenance, no session of their own and a free slot. A busy machine counts as not startable even
   * where it allows a takeover. It is a hint: the start itself is checked again.
   */
  private async withStartHints(
    user: AuthenticatedUser,
    found: { resource: ResourceRecord; lastUsedAt: Date }[],
  ): Promise<RecentlyUsedResource[]> {
    const machineIds = found
      .filter(({ resource }) => resource.type === ResourceType.Machine)
      .map(({ resource }) => resource.id);
    const [activeByResource, underMaintenance] = await Promise.all([
      this.sessions.findActiveSessionsByResource(machineIds),
      this.maintenance.getActiveMaintenanceResourceIds(machineIds),
    ]);

    return Promise.all(
      found.map(async ({ resource, lastUsedAt }) => {
        const active = activeByResource.get(resource.id) ?? [];
        const inUseByMe = active.some((session) => session.userId === user.id);
        const canStart =
          resource.type === ResourceType.Machine &&
          resource.supervisionMode !== SupervisionMode.SUPERVISION_REQUIRED &&
          !underMaintenance.has(resource.id) &&
          !inUseByMe &&
          active.length < (resource.maxParallelSessions ?? 1) &&
          (await this.access.canControllResource(resource.id, user));
        return { resource, lastUsedAt, canStart, inUseByMe };
      }),
    );
  }
}
