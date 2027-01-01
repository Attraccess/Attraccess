// The SQL that turns usage records into sessions, shared by every usage statistics query
// FEATURE: usage statistics, aggregated in PostgreSQL
import { ResourceUsageAction } from '@attraccess/application-models';
import type { UsageSessionsScope } from '../../../analytics/usage-statistics/usage-statistics-reader.port';

/** Collects positional parameters; `add` returns the placeholder of the value. */
export class SqlParameters {
  readonly values: unknown[] = [];

  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

/** Conditions on the resource column, which must name its table: in the chosen group and among the chosen resources. */
export function resourceFilterSql(
  column: string,
  { resourceGroupId, resourceIds }: { resourceGroupId?: number; resourceIds?: number[] },
  parameters: SqlParameters,
): string[] {
  const conditions: string[] = [];
  if (resourceGroupId !== undefined) {
    conditions.push(
      `EXISTS (SELECT 1 FROM "resource_groups_resource_group" "membership" WHERE "membership"."resourceId" = ${column}` +
        ` AND "membership"."resourceGroupId" = ${parameters.add(resourceGroupId)})`,
    );
  }
  if (resourceIds) conditions.push(`${column} = ANY(${parameters.add(resourceIds)}::int[])`);
  return conditions;
}

/**
 * `WITH` clause providing `sessions`: one row per finished session that started in the scope, the parts a project
 * switch split it into joined. Columns: id, userId, resourceId, supervisorUserId, startTime and ms (its duration).
 * With `userIds`, only sessions these people held or supervised are read.
 */
export function sessionsCte(scope: UsageSessionsScope, parameters: SqlParameters): string {
  const range = `BETWEEN ${parameters.add(scope.start)} AND ${parameters.add(scope.end)}`;
  const conditions = [
    `"usageAction" = ${parameters.add(ResourceUsageAction.Usage)}`,
    `"lifecyclePending" = false`,
    // Not COALESCE("sessionStartTime", "startTime"): PostgreSQL has no statistics for an expression. It would expect
    // very few rows, and with a group and a resource compare every record with every other one.
    `(("sessionStartTime" IS NULL AND "startTime" ${range}) OR "sessionStartTime" ${range})`,
    ...resourceFilterSql('"resource_usage"."resourceId"', scope, parameters),
  ];
  if (scope.userIds) {
    const ids = parameters.add(scope.userIds);
    conditions.push(`("userId" = ANY(${ids}::int[]) OR "supervisorUserId" = ANY(${ids}::int[]))`);
  }
  const maxMs = scope.maxSessionHours === undefined ? undefined : parameters.add(scope.maxSessionHours * 3_600_000);

  return `WITH RECURSIVE "part" AS MATERIALIZED (
      SELECT "id", "previousUsageId", "userId", "resourceId", "supervisorUserId", "startTime",
        (GREATEST(EXTRACT(EPOCH FROM ("endTime" - "startTime")), 0) * 1000)::bigint AS "ms",
        "endTime" IS NULL AS "running"
      FROM "resource_usage"
      WHERE ${conditions.join(' AND ')}
    ),
    "continuation" AS MATERIALIZED (
      SELECT "part".* FROM "part"
      WHERE "part"."previousUsageId" IN (SELECT "id" FROM "part")
    ),
    "chain" AS (
      SELECT "id", "previousUsageId" AS "rootId", "ms", "running" FROM "continuation"
      WHERE "previousUsageId" NOT IN (SELECT "id" FROM "continuation")
      UNION ALL
      SELECT "next"."id", "chain"."rootId", "next"."ms", "next"."running"
      FROM "chain" JOIN "continuation" "next" ON "next"."previousUsageId" = "chain"."id"
    ),
    "rest" AS (
      SELECT "rootId", SUM("ms")::bigint AS "ms", bool_or("running") AS "running" FROM "chain" GROUP BY "rootId"
    ),
    "sessions" AS MATERIALIZED (
      SELECT "part"."id", "part"."userId", "part"."resourceId", "part"."supervisorUserId", "part"."startTime",
        "part"."ms" + COALESCE("rest"."ms", 0) AS "ms"
      FROM "part" LEFT JOIN "rest" ON "rest"."rootId" = "part"."id"
      WHERE NOT "part"."running" AND "rest"."running" IS NOT TRUE
        AND NOT EXISTS (SELECT 1 FROM "continuation" WHERE "continuation"."id" = "part"."id")
        ${maxMs ? `AND "part"."ms" + COALESCE("rest"."ms", 0) <= ${maxMs}` : ''}
    )`;
}

/** A sum of milliseconds as minutes, 0 without rows. */
export const minutesSql = (aggregate: string) => `(COALESCE(${aggregate}, 0) / 60000.0)::float8`;

/** A JSON array of the subquery's rows, in its order. */
export const jsonRowsSql = (subquery: string) =>
  `(SELECT COALESCE(json_agg("row"), '[]'::json) FROM (${subquery}) "row")`;

/** Sessions, minutes and active members of the rows an aggregate sees. */
export const figuresSql = (filter = 'TRUE') =>
  `json_build_object('sessions', COUNT(*) FILTER (WHERE ${filter}),` +
  ` 'minutes', ${minutesSql(`SUM("ms") FILTER (WHERE ${filter})`)},` +
  ` 'activeMembers', COUNT(DISTINCT "userId") FILTER (WHERE ${filter}))`;
