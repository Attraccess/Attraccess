import type { UsageSession } from '@attraccess/application-models';
import type { AuthenticatedWebSocket } from '../../websocket.types';
import type { ResourceListServiceResourceListPayloadContext } from './payload';
import { readerAutoEnd } from './reader-session';
import { sessionStartOf } from '@attraccess/application-models';

/** Readers show at most this many sessions elsewhere (firmware MAX_SESSIONS_ELSEWHERE); `total` stays exact. */
export const MAX_SESSIONS_ELSEWHERE = 10;

type Context = Pick<
  ResourceListServiceResourceListPayloadContext,
  'resourceUsageService' | 'resourceMaintenanceService' | 'listVisibility'
>;

/** Soonest automatic stop first, then the sessions without one, earliest started first. */
function bySoonestStop(a: UsageSession, b: UsageSession): number {
  const stop = (session: UsageSession) => session.autoEndAt?.getTime() ?? Number.POSITIVE_INFINITY;
  if (stop(a) !== stop(b)) return stop(a) < stop(b) ? -1 : 1;
  return a.startTime.getTime() - b.startTime.getTime() || a.id - b.id;
}

/**
 * The card holder's own running sessions on machines that are not attached to this reader (ATT-1569). Only ever read
 * for the user a connection verified, and only for readers that show them (capabilities.sessionOverview).
 */
export class OwnSessionsElsewhere {
  private readonly byUser = new Map<number, Promise<UsageSession[]>>();

  constructor(
    private readonly context: Context,
    private readonly attachedResourceIds: ReadonlySet<number>,
    private readonly offsetMinutes: (at: Date) => number,
  ) {}

  private of(userId: number): Promise<UsageSession[]> {
    let sessions = this.byUser.get(userId);
    if (!sessions) {
      sessions = this.context.resourceUsageService
        .getActiveSessionsOfUser(userId)
        .then((all) => all.filter((session) => !this.attachedResourceIds.has(session.resourceId)).sort(bySoonestStop));
      this.byUser.set(userId, sessions);
    }
    return sessions;
  }

  /** The connections a change of these machines concerns: their card holder has, or had at the last list, a session there. */
  async affectedSockets(
    sockets: AuthenticatedWebSocket[],
    resourceIds: ReadonlySet<number>,
  ): Promise<AuthenticatedWebSocket[]> {
    const affected = await Promise.all(
      sockets.map(async (socket) => {
        const { verifiedUserId: userId, sessionOverview, sessionsElsewhereOn: last } = socket.state;
        if (userId == null || !sessionOverview) return false;
        if (last?.userId === userId && last.resourceIds.some((id) => resourceIds.has(id))) return true;
        return (await this.of(userId)).some((session) => resourceIds.has(session.resourceId));
      }),
    );
    return sockets.filter((_, index) => affected[index]);
  }

  /** Notes which machines this connection was told about, so it also hears when the session there has ended. */
  async remember(socket: AuthenticatedWebSocket, userId: number): Promise<void> {
    const resourceIds = [...new Set((await this.of(userId)).map((session) => session.resourceId))];
    socket.state.sessionsElsewhereOn = { userId, resourceIds };
  }

  async payloadFor(
    user: Parameters<Context['resourceMaintenanceService']['getMaintenanceManagedResourceIds']>[0],
    permissions: Parameters<Context['resourceMaintenanceService']['getMaintenanceManagedResourceIds']>[2],
    maintenanceLicensed: boolean,
  ) {
    const sessions = await this.of(user.id);
    const listed = sessions.slice(0, MAX_SESSIONS_ELSEWHERE);
    const asks = await this.machinesToAskAbout(listed, user, permissions, maintenanceLicensed);
    const now = new Date();
    return {
      total: sessions.length,
      sessions: listed.map((session) => {
        const startedAt = sessionStartOf(session);
        return {
          id: session.id,
          resourceId: session.resourceId,
          resourceName: session.resource?.name ?? '',
          startTime: startedAt.toISOString(),
          startTimeUtcOffsetMinutes: this.offsetMinutes(startedAt),
          // Relative, so a reader without a wall clock still shows how long it has been running.
          runningSeconds: Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 1000)),
          askMaintenanceCheckOnEnd: asks.has(session.resourceId),
          ...readerAutoEnd(session, this.offsetMinutes, now),
        };
      }),
    };
  }

  /** The machines whose end asks "Is the machine OK?": the rule attached machines follow. */
  private async machinesToAskAbout(
    sessions: UsageSession[],
    user: Parameters<OwnSessionsElsewhere['payloadFor']>[0],
    permissions: Parameters<OwnSessionsElsewhere['payloadFor']>[1],
    maintenanceLicensed: boolean,
  ): Promise<Set<number>> {
    const asking = sessions
      .filter((session) => session.resource?.askMaintenanceCheckOnSessionEnd)
      .map((session) => session.resourceId);
    if (!maintenanceLicensed || asking.length === 0) return new Set();
    const [managed, visible] = await Promise.all([
      this.context.resourceMaintenanceService.getMaintenanceManagedResourceIds(user, asking, permissions),
      this.context.listVisibility.filterVisible({ id: user.id, effectivePermissions: permissions }, asking),
    ]);
    return new Set(visible.filter((id) => !managed.has(id)));
  }
}
