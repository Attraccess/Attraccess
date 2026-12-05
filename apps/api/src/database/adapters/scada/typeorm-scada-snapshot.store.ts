import { Injectable } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import {
  Attractap,
  PluginReaderEntity,
  Resource,
  ResourceHealthState,
  ResourceMaintenance,
  ResourceMaintenanceRequest,
  ResourceMeter,
  ResourceOperatingInterval,
  ResourceUsage,
  User,
} from '@attraccess/database-entities';
import { MaintenanceRequestStatus, ResourceHealthStatus, sessionStartOf } from '@attraccess/application-models';
import { EntityManager, In, IsNull, LessThanOrEqual } from 'typeorm';
import type {
  ScadaEndedSessionRow,
  ScadaReaderRow,
  ScadaResourceRow,
  ScadaSessionRow,
  ScadaSnapshotStore,
  ScadaUserName,
} from '../../../scada/snapshot/scada-snapshot-store.port';
import { activeUsageSql, activeUsageWhere } from '../usage/active-usage-queries';
import { type SessionChain, sessionChains } from '../usage/session-chains';
import { lastPartCondition } from '../usage/session-part-conditions';
import { consumptionByUsage, summedConsumption } from './scada-session-consumption';

/**
 * The newest ended session of each resource, one lookup per resource in IDX_resource_usage_ended_sessions. Its WHERE
 * repeats the index's condition: door actions are ended rows too, and a door has many.
 */
export const LAST_SESSIONS = `
  SELECT "last".* FROM unnest($1::int[]) AS "wanted"("resourceId")
  CROSS JOIN LATERAL (
    SELECT u."id", u."resourceId", u."userId", u."startTime", u."sessionStartTime", u."previousUsageId",
           u."endTime", u."projectId", p."name" AS "projectName", u."endReason"
    FROM "resource_usage" u LEFT JOIN "project" p ON p."id" = u."projectId"
    WHERE u."resourceId" = "wanted"."resourceId" AND u."endTime" IS NOT NULL AND u."lifecyclePending" = false
      AND u."usageAction" = 'usage'
      -- The part a project switch closed did not end its session.
      AND ${lastPartCondition('u')}
    ORDER BY u."endTime" DESC, u."id" DESC LIMIT 1
  ) AS "last"`;

type LastSessionRow = ScadaEndedSessionRow & {
  resourceId: number;
  sessionStartTime: Date | null;
  previousUsageId: number | null;
};

/** One row set per kind of data, for all wanted resources at once: the cost does not grow with queries per resource. */
@Injectable()
export class TypeOrmScadaSnapshotStore implements ScadaSnapshotStore {
  constructor(@InjectEntityManager() private readonly manager: EntityManager) {}

  async resources(ids?: number[]): Promise<ScadaResourceRow[]> {
    if (ids && ids.length === 0) return [];
    const resources = await this.manager.find(Resource, {
      where: ids ? { id: In(ids) } : {},
      select: { id: true, name: true },
      order: { id: 'ASC' },
    });
    if (resources.length === 0) return [];
    const rows = new Map<number, ScadaResourceRow>(
      resources.map(({ id, name }) => [
        id,
        {
          id,
          name,
          activeSessions: [],
          lastSession: null,
          unhealthyReasons: null,
          operating: false,
          maintenance: null,
          openMaintenanceRequests: 0,
          meters: [],
          lastSessionConsumption: {},
        },
      ]),
    );
    const wanted = [...rows.keys()];
    await Promise.all([
      this.addActiveSessions(rows, wanted),
      this.addLastSessions(rows, wanted),
      this.addHealth(rows, wanted),
      this.addOperating(rows, wanted),
      this.addMaintenance(rows, wanted),
      this.addMeters(rows, wanted),
    ]);
    return [...rows.values()];
  }

  async readers(): Promise<ScadaReaderRow[]> {
    const [attractaps, pluginReaders] = await Promise.all([
      this.manager.find(Attractap, { relations: { resources: true }, order: { id: 'ASC' } }),
      this.manager.find(PluginReaderEntity, { relations: { resource: true }, order: { id: 'ASC' } }),
    ]);
    return [
      ...attractaps.map((reader) => ({
        kind: 'attractap' as const,
        id: reader.id,
        name: reader.name,
        lastConnection: reader.lastConnection ?? null,
        firmwareVersion: reader.firmware?.version ?? null,
        resourceIds: (reader.resources ?? []).filter((resource) => !resource.deletedAt).map((resource) => resource.id),
      })),
      ...pluginReaders.map((reader) => ({
        kind: 'plugin' as const,
        id: reader.id,
        name: reader.name,
        lastConnection: null,
        firmwareVersion: null,
        resourceIds: reader.resource && !reader.resource.deletedAt ? [reader.resource.id] : [],
      })),
    ];
  }

  async stats(): Promise<{ resources: number; resourcesInUse: number; activeSessions: number }> {
    const [resources, usage] = await Promise.all([
      this.manager.count(Resource),
      this.manager
        .createQueryBuilder(ResourceUsage, 'usage')
        .innerJoin('usage.resource', 'resource', 'resource.deletedAt IS NULL')
        .where(activeUsageSql('usage'))
        .select('COUNT(*)', 'sessions')
        .addSelect('COUNT(DISTINCT usage.resourceId)', 'inUse')
        .getRawOne<{ sessions: string; inUse: string }>(),
    ]);
    return { resources, resourcesInUse: Number(usage?.inUse ?? 0), activeSessions: Number(usage?.sessions ?? 0) };
  }

  async userNames(ids: number[]): Promise<Map<number, ScadaUserName>> {
    if (ids.length === 0) return new Map();
    const users = await this.manager.find(User, {
      where: { id: In(ids) },
      select: { id: true, username: true, firstName: true, lastName: true },
    });
    return new Map(users.map(({ id, username, firstName, lastName }) => [id, { username, firstName, lastName }]));
  }

  private async addActiveSessions(rows: Map<number, ScadaResourceRow>, ids: number[]): Promise<void> {
    const sessions = await this.manager.find(ResourceUsage, {
      where: { resourceId: In(ids), ...activeUsageWhere() },
      relations: { project: true },
      order: { startTime: 'DESC', id: 'DESC' },
    });
    const chains = await sessionChains(this.manager, sessions);
    const earlierParts = [...chains].flatMap(([usageId, chain]) => chain.partIds.filter((id) => id !== usageId));
    const consumed = await consumptionByUsage(this.manager, earlierParts);
    // Newest session first: a project switch does not make a session newer than one started after it.
    const newestFirst = (a: ResourceUsage, b: ResourceUsage) =>
      sessionStartOf(b).getTime() - sessionStartOf(a).getTime() || b.id - a.id;
    for (const session of sessions.sort(newestFirst)) {
      const chain = chains.get(session.id) as SessionChain;
      const row: ScadaSessionRow = {
        id: chain.firstId,
        usageId: session.id,
        userId: session.userId,
        startTime: sessionStartOf(session),
        projectId: session.projectId,
        projectName: session.project?.name ?? null,
        supervised: session.supervisorUserId !== null,
        earlierConsumption: summedConsumption(
          consumed,
          chain.partIds.filter((id) => id !== session.id),
        ),
      };
      rows.get(session.resourceId)?.activeSessions.push(row);
    }
  }

  private async addLastSessions(rows: Map<number, ScadaResourceRow>, ids: number[]): Promise<void> {
    const ended: LastSessionRow[] = await this.manager.query(LAST_SESSIONS, [ids]);
    const chains = await sessionChains(this.manager, ended);
    const consumed = await consumptionByUsage(
      this.manager,
      [...chains.values()].flatMap((chain) => chain.partIds),
    );
    for (const last of ended) {
      const row = rows.get(last.resourceId);
      const chain = chains.get(last.id);
      if (!row || !chain) continue;
      row.lastSession = {
        id: chain.firstId,
        userId: last.userId,
        startTime: sessionStartOf(last),
        endTime: last.endTime,
        projectId: last.projectId,
        projectName: last.projectName,
        endReason: last.endReason,
      };
      row.lastSessionConsumption = summedConsumption(consumed, chain.partIds);
    }
  }

  private async addHealth(rows: Map<number, ScadaResourceRow>, ids: number[]): Promise<void> {
    const unhealthy = await this.manager.find(ResourceHealthState, {
      where: { resourceId: In(ids), status: ResourceHealthStatus.UNHEALTHY },
      order: { identifier: 'ASC' },
    });
    for (const entry of unhealthy) {
      const row = rows.get(entry.resourceId);
      if (row) (row.unhealthyReasons ??= []).push(entry.reason ?? '');
    }
  }

  private async addOperating(rows: Map<number, ScadaResourceRow>, ids: number[]): Promise<void> {
    const open = await this.manager.find(ResourceOperatingInterval, {
      where: { resourceId: In(ids), endTime: IsNull() },
      select: { id: true, resourceId: true },
    });
    for (const interval of open) {
      const row = rows.get(interval.resourceId);
      if (row) row.operating = true;
    }
  }

  private async addMaintenance(rows: Map<number, ScadaResourceRow>, ids: number[]): Promise<void> {
    // Active as the usage gate sees it: started and not finished (completedAt unset). endTime is only an estimate.
    const [active, requests] = await Promise.all([
      this.manager.find(ResourceMaintenance, {
        where: { resourceId: In(ids), startTime: LessThanOrEqual(new Date()), completedAt: IsNull() },
        relations: { maintenanceSchedule: true },
        order: { startTime: 'ASC', id: 'ASC' },
      }),
      this.manager
        .createQueryBuilder(ResourceMaintenanceRequest, 'request')
        .where('request.resourceId IN (:...ids)', { ids })
        .andWhere('request.status = :status', { status: MaintenanceRequestStatus.OPEN })
        .select('request.resourceId', 'resourceId')
        .addSelect('COUNT(*)', 'count')
        .groupBy('request.resourceId')
        .getRawMany<{ resourceId: number; count: string }>(),
    ]);
    for (const maintenance of active) {
      const row = rows.get(maintenance.resourceId);
      if (!row) continue;
      const scheduled = Boolean(maintenance.maintenanceSchedule);
      row.maintenance ??= { reason: maintenance.reason, since: maintenance.startTime, scheduled };
      // Service is due as long as any running maintenance came from a schedule.
      row.maintenance.scheduled ||= scheduled;
    }
    for (const request of requests) {
      const row = rows.get(request.resourceId);
      if (row) row.openMaintenanceRequests = Number(request.count);
    }
  }

  private async addMeters(rows: Map<number, ScadaResourceRow>, ids: number[]): Promise<void> {
    const meters = await this.manager.find(ResourceMeter, {
      where: { resourceId: In(ids), archivedAt: IsNull() },
      order: { id: 'ASC' },
    });
    for (const meter of meters) {
      rows.get(meter.resourceId)?.meters.push({
        id: meter.id,
        name: meter.name,
        lifetimeValue: meter.lifetimeValue,
        observedAt: meter.latestObservedAt,
      });
    }
  }
}
