import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ReleaseDecisionCounter } from '@attraccess/database-entities';
import {
  ReleaseOutcome,
  type ReleaseDecision,
  type ReleaseDecisionCounterRecord,
  type ReleaseDenialReason,
} from '@attraccess/application-models';
import { In, Repository } from 'typeorm';
import type { ReleaseDecisionStore } from '../../../resources/release-decisions/release-decision-store.port';

/**
 * One statement counts a decision, so concurrent attempts on any API instance never lose one. A resource that does
 * not exist or was deleted selects no row and is not counted.
 */
const INCREMENT = `
  INSERT INTO "release_decision_counter" ("resourceId", "outcome", "reason", "count", "lastAt", "lastUserId")
  SELECT "id", $2, $3, 1, $4, $5 FROM "resource" WHERE "id" = $1 AND "deletedAt" IS NULL
  ON CONFLICT ("resourceId", "outcome", "reason") DO UPDATE SET
    "count" = "release_decision_counter"."count" + 1,
    "lastUserId" = CASE WHEN EXCLUDED."lastAt" >= "release_decision_counter"."lastAt"
      THEN EXCLUDED."lastUserId" ELSE "release_decision_counter"."lastUserId" END,
    "lastAt" = GREATEST(EXCLUDED."lastAt", "release_decision_counter"."lastAt")
  RETURNING "resourceId"`;

@Injectable()
export class TypeOrmReleaseDecisionStore implements ReleaseDecisionStore {
  constructor(
    @InjectRepository(ReleaseDecisionCounter) private readonly counters: Repository<ReleaseDecisionCounter>,
  ) {}

  async increment({ resourceId, outcome, reason, at, userId }: ReleaseDecision): Promise<boolean> {
    const rows: unknown[] = await this.counters.query(INCREMENT, [resourceId, outcome, reason ?? '', at, userId]);
    return rows.length > 0;
  }

  async list(resourceIds?: number[]): Promise<ReleaseDecisionCounterRecord[]> {
    if (resourceIds && resourceIds.length === 0) return [];
    const rows = await this.counters.find(resourceIds ? { where: { resourceId: In(resourceIds) } } : {});
    return rows.map((row) => ({
      resourceId: row.resourceId,
      outcome: row.outcome as ReleaseOutcome,
      reason: (row.reason || null) as ReleaseDenialReason | null,
      count: Number(row.count),
      lastAt: row.lastAt,
      lastUserId: row.lastUserId,
    }));
  }

  async totals(): Promise<{ granted: number; denied: number }> {
    const rows: { outcome: string; total: string }[] = await this.counters.query(
      `SELECT c."outcome", SUM(c."count") AS "total" FROM "release_decision_counter" c
       JOIN "resource" r ON r."id" = c."resourceId" AND r."deletedAt" IS NULL GROUP BY c."outcome"`,
    );
    const total = (outcome: ReleaseOutcome) => Number(rows.find((row) => row.outcome === outcome)?.total ?? 0);
    return { granted: total(ReleaseOutcome.GRANTED), denied: total(ReleaseOutcome.DENIED) };
  }

  async deleteForResource(resourceId: number): Promise<void> {
    await this.counters.delete({ resourceId });
  }
}
