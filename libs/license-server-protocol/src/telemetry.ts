import { z } from 'zod';

const count = z.number().int().min(0).max(1_000_000_000);

/**
 * One daily telemetry report: counts, totals and install facts only. The schema is strict, so a report with any other
 * field (an email, a name, an id) is refused; keep it that way.
 */
export const telemetryReportSchema = z.strictObject({
  protocolVersion: z.number().int().positive(),
  /**
   * The UTC day the activity totals are about (`YYYY-MM-DD`): the last complete day, the one before the report is sent.
   * The sizes and install facts are those at sending time.
   */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  install: z.strictObject({
    attraccessVersion: z.string().min(1).max(100),
    method: z.enum(['docker', 'balena', 'other']),
    nodeVersion: z.string().min(1).max(50),
    uptimeSeconds: count,
    language: z.string().min(1).max(20),
  }),
  size: z.strictObject({
    users: count,
    resources: count,
    readers: count,
    groups: count,
    plugins: z
      .array(z.strictObject({ name: z.string().min(1).max(200), version: z.string().min(1).max(100) }))
      .max(500),
  }),
  activity: z.strictObject({
    usageSessions: count,
    usageMinutes: count,
    cardSignIns: count,
    activeUsers: count,
  }),
  license: z.strictObject({
    state: z.enum(['non-profit', 'commercial', 'none']),
    modules: z.array(z.string().min(1).max(100)).max(100),
    /** The current count and the license limit of users and resources; `limit` is `null` when unlimited. */
    usage: z.strictObject({
      users: z.strictObject({ count, limit: count.nullable() }),
      resources: z.strictObject({ count, limit: count.nullable() }),
    }),
  }),
});
export type TelemetryReport = z.infer<typeof telemetryReportSchema>;
