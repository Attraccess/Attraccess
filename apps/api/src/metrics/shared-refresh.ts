/**
 * Wraps a gauge's database query for the metrics collection. At most one runs at a time; concurrent scrapes share it.
 * Each caller fails after the deadline, but a query that is still running is joined rather than restarted, so a slow
 * database never piles up queries.
 */
export function sharedRefresh(description: string, deadlineMs: number, collect: () => Promise<void>) {
  let inFlight: Promise<void> | null = null;
  return (): Promise<void> => {
    inFlight ??= collect().finally(() => {
      inFlight = null;
    });
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${description} exceeded ${deadlineMs}ms`)), deadlineMs);
    });
    return Promise.race([inFlight, deadline]).finally(() => clearTimeout(timer));
  };
}
