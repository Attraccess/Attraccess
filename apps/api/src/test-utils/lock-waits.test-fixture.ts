/** Resolves once `check` holds, looking every few milliseconds; fails with `what` when it never does. */
export async function until(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const giveUpAt = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > giveUpAt) throw new Error(`Timed out waiting until ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Anything that runs SQL on the test database, such as its data source. */
type SqlRunner = { query(sql: string): Promise<unknown> };

/** Whether some transaction of the test database waits for a lock (a row) another one holds. */
export async function someoneWaitsForALock(source: SqlRunner): Promise<boolean> {
  const [{ waiting }] = (await source.query(
    `SELECT count(*)::int AS waiting FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event_type = 'Lock'`,
  )) as Array<{ waiting: number }>;
  return waiting > 0;
}
