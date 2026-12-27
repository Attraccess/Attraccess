// The locks that the flow of a session start or stop asks of iPads. They wait in the row of that session change
// (`resource_usage_lifecycle_attempt.companionLocks`: device ID -> `{ locked, at }`) and reach `companion_device` in the
// transaction that carries the change out; a change that is taken back takes them along. The only place that knows both
// tables: the stores of the devices and of the usage sessions call it.
import type { EntityManager } from 'typeorm';

/** Machines can share an iPad: what one of them asked for before the last change of the iPad is out of date. */
const IS_NEWER = `("device"."lockChangedAt" IS NULL
  OR "device"."lockChangedAt" <= to_timestamp(("lock".value ->> 'at')::double precision))`;

/** False when the session change is over already. */
export async function askForLock(
  manager: EntityManager,
  attemptId: string,
  deviceId: number,
  locked: boolean,
): Promise<boolean> {
  // One statement, so that parallel branches of a flow do not overwrite each other's locks.
  const [, changed] = await manager.query(
    `UPDATE "resource_usage_lifecycle_attempt"
     SET "companionLocks" = "companionLocks" || jsonb_build_object($2::text,
       jsonb_build_object('locked', $3::boolean, 'at', extract(epoch FROM clock_timestamp())))
     WHERE "id" = $1`,
    [attemptId, String(deviceId), locked],
  );
  return changed > 0;
}

/** What the session changes under way ask of each iPad: the newest one counts. */
export async function locksAskedFor(manager: EntityManager): Promise<Map<number, boolean>> {
  const asked: Array<{ deviceId: string; locked: boolean }> = await manager.query(
    `SELECT "lock".key AS "deviceId", ("lock".value ->> 'locked')::boolean AS "locked"
     FROM "resource_usage_lifecycle_attempt" "attempt", jsonb_each("attempt"."companionLocks") "lock"
     JOIN "companion_device" "device" ON "device"."id" = "lock".key::integer AND ${IS_NEWER}
     ORDER BY ("lock".value ->> 'at')::numeric ASC`,
  );
  return new Map(asked.map(({ deviceId, locked }) => [Number(deviceId), locked]));
}

/** The session change takes place: what it asked for is the state of those iPads from now on. */
export async function applyLocks(manager: EntityManager, attemptId: string): Promise<void> {
  await manager.query(
    `UPDATE "companion_device" "device" SET "locked" = ("lock".value ->> 'locked')::boolean,
       "lockChangedAt" = to_timestamp(("lock".value ->> 'at')::double precision)
     FROM "resource_usage_lifecycle_attempt" "attempt", jsonb_each("attempt"."companionLocks") "lock"
     WHERE "attempt"."id" = $1 AND "device"."id" = "lock".key::integer AND ${IS_NEWER}`,
    [attemptId],
  );
}
