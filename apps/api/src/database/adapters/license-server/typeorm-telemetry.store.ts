import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Attractap, NFCCard, Resource, ResourceGroup, ResourceUsage, User } from '@attraccess/database-entities';
import { ResourceUsageAction } from '@attraccess/application-models';
import { Between, Repository } from 'typeorm';
import type { TelemetryFacts, TelemetryStore } from '../../../license-server/telemetry-store.port';

@Injectable()
export class TypeOrmTelemetryStore implements TelemetryStore {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Resource) private readonly resources: Repository<Resource>,
    @InjectRepository(Attractap) private readonly readers: Repository<Attractap>,
    @InjectRepository(ResourceGroup) private readonly groups: Repository<ResourceGroup>,
    @InjectRepository(ResourceUsage) private readonly usages: Repository<ResourceUsage>,
    @InjectRepository(NFCCard) private readonly cards: Repository<NFCCard>,
  ) {}

  async readFacts(dayStart: Date, dayEnd: Date): Promise<TelemetryFacts> {
    const [users, resources, readers, groups, activity, cardSignIns] = await Promise.all([
      this.users.count(),
      this.resources.count(),
      this.readers.count(),
      this.groups.count(),
      this.readActivity(dayStart, dayEnd),
      this.cards.count({ where: { lastSeen: Between(dayStart, new Date(dayEnd.getTime() - 1)) } }),
    ]);
    return { users, resources, readers, groups, ...activity, cardSignIns };
  }

  /**
   * The usage sessions started in the day, in one scan. A lifecycle reservation is no session yet. The part after a
   * project switch continues its session: its minutes count, but not as another session. A session still open has no
   * duration yet (`usageInMinutes` is -1): it counts as a session and its user as active, but adds no minutes.
   */
  private async readActivity(
    dayStart: Date,
    dayEnd: Date,
  ): Promise<Pick<TelemetryFacts, 'usageSessions' | 'usageMinutes' | 'activeUsers'>> {
    const row = await this.usages
      .createQueryBuilder('usage')
      .select('COUNT(*) FILTER (WHERE usage.previousUsageId IS NULL)', 'sessions')
      .addSelect('COALESCE(SUM(usage.usageInMinutes) FILTER (WHERE usage.endTime IS NOT NULL), 0)', 'minutes')
      .addSelect('COUNT(DISTINCT usage.userId)', 'users')
      .where('usage.usageAction = :action', { action: ResourceUsageAction.Usage })
      .andWhere('usage.lifecyclePending = false')
      .andWhere('usage.startTime >= :dayStart AND usage.startTime < :dayEnd', { dayStart, dayEnd })
      .getRawOne<{ sessions: string | number; minutes: string | number; users: string | number }>();
    return {
      usageSessions: Number(row?.sessions ?? 0),
      usageMinutes: Math.max(0, Math.round(Number(row?.minutes ?? 0))),
      activeUsers: Number(row?.users ?? 0),
    };
  }
}
