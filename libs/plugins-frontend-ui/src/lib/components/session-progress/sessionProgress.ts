/** How far a session has come towards its automatic end, 0 to 100. */
export function sessionProgress(startedAt: Date, endsAt: Date, now: Date): number {
  const total = endsAt.getTime() - startedAt.getTime();
  if (!(total > 0)) return 100;
  const done = ((now.getTime() - startedAt.getTime()) / total) * 100;
  return Math.min(100, Math.max(0, done));
}
