// The sort key of a usage session's duration, for queries that alias the usage table as `usage`
// FEATURE: server-paged tables sort across all rows

/** The duration in minutes, null while the session runs (the stored column holds -1 then), so running sessions sort last. */
export const USAGE_DURATION_SORT_SQL = 'NULLIF(usage.usageInMinutes, -1)';
