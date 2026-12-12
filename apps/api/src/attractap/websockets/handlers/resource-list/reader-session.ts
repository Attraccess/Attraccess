import { sessionStartOf } from '@attraccess/application-models';
import { formatUserDisplayName } from '@attraccess/shared';
import { extensionCap } from '../../../../resources/usage/session-duration/session-duration.rules';

/** What the reader's session list reads of a running usage session. */
export interface ReaderSessionSource {
  id: number;
  userId: number;
  startTime: Date;
  sessionStartTime?: Date | null;
  projectId?: number | null;
  project?: { name: string } | null;
  previousUsageId?: number | null;
  supervisorUserId?: number | null;
  autoEndAt?: Date | null;
  maxAutoEndAt?: Date | null;
  /** Always loaded for the active sessions the reader lists. */
  user?: { username: string; firstName?: string | null; lastName?: string | null } | null;
  supervisorUser?: { username: string; firstName?: string | null; lastName?: string | null } | null;
}

/**
 * The automatic end as the reader needs it (capabilities.sessionDuration). The seconds are relative to the moment the
 * list is built, so a reader without a wall clock still counts down; `autoEndAt` with its zone offset gives the
 * local "stops at" time. `extendLimitInSeconds` is how far the end can be pushed: the machine's maximum, or the
 * 30 day limit when it has none (`hasMaxSessionTime` tells which).
 */
export function readerAutoEnd(session: ReaderSessionSource, offsetMinutes: (at: Date) => number, now: Date) {
  if (!session.autoEndAt) return {};
  const seconds = (at: Date) => Math.max(0, Math.floor((at.getTime() - now.getTime()) / 1000));
  return {
    autoEndAt: session.autoEndAt.toISOString(),
    autoEndUtcOffsetMinutes: offsetMinutes(session.autoEndAt),
    autoEndInSeconds: seconds(session.autoEndAt),
    hasMaxSessionTime: session.maxAutoEndAt != null,
    extendLimitInSeconds: seconds(
      extensionCap({
        startTime: session.startTime,
        sessionStartTime: session.sessionStartTime,
        maxAutoEndAt: session.maxAutoEndAt ?? null,
      }),
    ),
  };
}

export function toReaderSession(session: ReaderSessionSource, offsetMinutes: (at: Date) => number, now = new Date()) {
  // After a project switch the reader keeps showing since when the machine has been in use.
  const startedAt = sessionStartOf(session);
  return {
    id: session.id,
    user: {
      username: session.user.username,
      displayName: formatUserDisplayName(session.user),
    },
    startTime: startedAt.toISOString(),
    // Offset (minutes east of UTC) of the reader's time zone for this
    // specific instant, so the reader can render local wall-clock time without
    // a tz database. Computed per-timestamp, so it stays DST-correct.
    startTimeUtcOffsetMinutes: offsetMinutes(startedAt),
    ...(session.supervisorUser
      ? {
          supervisorUsername: session.supervisorUser.username,
          supervisorDisplayName: formatUserDisplayName(session.supervisorUser),
        }
      : {}),
    ...readerAutoEnd(session, offsetMinutes, now),
  };
}
