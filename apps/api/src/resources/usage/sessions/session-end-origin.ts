import type {
  EndedDespiteDevice,
  UsageSession,
  UsageSessionEndReason,
  UsageSessionUser,
} from '@attraccess/application-models';
import type { EndSessionOptions } from '../lifecycle/usage-lifecycle';

/** The server and flows end sessions in a user's name, so they are told apart before the person is looked at. */
export function endReasonOf(
  session: UsageSession,
  user: UsageSessionUser,
  isSessionOwner: boolean,
  options: EndSessionOptions,
): UsageSessionEndReason {
  if (options.autoEndReason) return 'auto_end';
  if (options.endedByFlow) return 'flow';
  if (isSessionOwner) return 'user';
  return session.supervisorUserId === user.id ? 'supervisor' : 'admin';
}

/** Neither the server's deadline nor a flow ends the session, but a person who can answer and be asked. */
export const isEndedByPerson = (options: EndSessionOptions): boolean => !options.autoEndReason && !options.endedByFlow;

/** The session that ended. `endedDespite` is set when its device did not do its part, so the machine may still be on. */
export type EndedUsageSession = UsageSession & { endedDespite?: EndedDespiteDevice };
