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
    const sessionsOfTheDay = this.usages
      .createQueryBuilder('usage')
      .where('usage.usageAction = :action', { action: ResourceUsageAction.Usage })
      .andWhere('usage.startTime >= :dayStart AND usage.startTime < :dayEnd', { dayStart, dayEnd });
    const [users, resources, readers, groups, usageSessions, totals, active, cardSignIns] = await Promise.all([
      this.users.count(),
      this.resources.count(),
      this.readers.count(),
      this.groups.count(),
      sessionsOfTheDay.clone().getCount(),
      sessionsOfTheDay
        .clone()
        .select('COALESCE(SUM(usage.usageInMinutes), 0)', 'minutes')
        .getRawOne<{ minutes: string | number }>(),
      sessionsOfTheDay.clone().select('COUNT(DISTINCT usage.userId)', 'count').getRawOne<{ count: string | number }>(),
      this.cards.count({ where: { lastSeen: Between(dayStart, new Date(dayEnd.getTime() - 1)) } }),
    ]);
    return {
      users,
      resources,
      readers,
      groups,
      usageSessions,
      usageMinutes: Math.max(0, Math.round(Number(totals?.minutes ?? 0))),
      cardSignIns,
      activeUsers: Number(active?.count ?? 0),
    };
  }
}
