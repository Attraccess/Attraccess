import {
  toUserSummary,
  toUserSummaryRelation,
  type ProjectRecord,
  type ResourceRecord,
  type UsageSession,
  type UsageSessionFormSubmission,
  type UserSummary,
} from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { isResourceManager } from '../../visibility/is-resource-manager';

/**
 * A user as usage-session responses carry them, for every caller (including the user themselves and managers): the
 * shared user summary. Balance, billing factor, external ID and account state come from the endpoints made for them
 * (`GET /users/me`, `GET /users/{id}`, billing).
 */
export type UsageSessionUserSummary = UserSummary;

/** The project of a session as responses carry it: its owner is a summary too. */
export type UsageSessionProjectResponse = Omit<ProjectRecord, 'owner'> & { owner?: UsageSessionUserSummary };

/** A form submission of a session as responses carry it. */
export type UsageSessionFormSubmissionResponse = Omit<UsageSessionFormSubmission, 'user'> & {
  user?: UsageSessionUserSummary | null;
};

/**
 * A usage session as responses carry it (the `ResourceUsage` schema). Every user in it is a summary. The session's
 * `billingFactor` snapshot is only there for callers who may see it (see {@link canSeeSessionBilling}); for everyone
 * else the key is absent, so it cannot be mistaken for the null of a legacy session. The bill never is part of it.
 */
export type UsageSessionResponse = Omit<
  UsageSession,
  | 'user'
  | 'supervisorUser'
  | 'formSubmissions'
  | 'project'
  | 'billingFactor'
  | 'billingTransaction'
  | 'autoEndWarnedOffsetMinutes'
> & {
  billingFactor?: number | null;
  user?: UsageSessionUserSummary | null;
  supervisorUser?: UsageSessionUserSummary | null;
  project?: UsageSessionProjectResponse | null;
  formSubmissions?: UsageSessionFormSubmissionResponse[];
};

export interface UsageSessionResponseOptions {
  /** Whether the session's `billingFactor` snapshot is included; see {@link canSeeSessionBilling}. */
  showBillingFactor: boolean;
}

/** The caller a response is made for. */
export type UsageSessionViewer = Pick<AuthenticatedUser, 'id' | 'effectivePermissions'>;

/**
 * Who may see the billing figures of a session: its own user, billing readers and managers, and resource managers.
 * `GET /billing/usages/:usageId/running-part` admits the same group except billing readers (`billing.read`).
 */
export function canSeeSessionBilling(viewer: UsageSessionViewer, session: Pick<UsageSession, 'userId'>): boolean {
  if (session.userId != null && session.userId === viewer.id) return true;
  const permissions = viewer.effectivePermissions;
  return (
    permissions?.has('billing.read') === true ||
    permissions?.has('billing.manage') === true ||
    isResourceManager(viewer)
  );
}

function toProjectResponse(project: ProjectRecord): UsageSessionProjectResponse {
  const response: UsageSessionProjectResponse = {
    id: project.id,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    archivedAt: project.archivedAt,
    name: project.name,
    description: project.description,
    logo: project.logo,
  };
  if (project.owner !== undefined) response.owner = toUserSummary(project.owner);
  return response;
}

/** The resource of a session without its own sessions and introductions, which would carry other users unmapped. */
function toResourceResponse(resource: ResourceRecord): ResourceRecord {
  const response = { ...resource };
  delete response.usages;
  delete response.introductions;
  return response;
}

function toFormSubmissionResponse(submission: UsageSessionFormSubmission): UsageSessionFormSubmissionResponse {
  const { user, ...rest } = submission;
  return user === undefined ? rest : { ...rest, user: toUserSummaryRelation(user) };
}

/**
 * Every field of a session, decided one by one: `true` fields are copied as they are, the others are mapped below or
 * never sent. A field added to `UsageSession` does not compile until it is listed here, and a key the type does not
 * know (a column a read happened to carry) is never copied.
 */
const COPIED_SESSION_FIELDS = {
  id: true,
  usageAction: true,
  resourceId: true,
  userId: true,
  startTime: true,
  startNotes: true,
  endTime: true,
  endNotes: true,
  usageInMinutes: true,
  projectId: true,
  previousUsageId: true,
  projectSwitchCharging: true,
  sessionStartTime: true,
  isFinalized: true,
  lifecyclePending: true,
  supervisorUserId: true,
  sessionDurationCreditsPerMinute: true,
  operatingDurationCreditsPerMinute: true,
  creditsPerUsage: true,
  meterRates: true,
  attributedOperatingDurationInMinutes: true,
  autoEndAt: true,
  maxAutoEndAt: true,
  estimatedDurationMinutes: true,
  // Only for callers who may see it (see canSeeSessionBilling).
  billingFactor: false,
  // The warning bookkeeping is internal, and the bill is read through the billing endpoints.
  autoEndWarnedOffsetMinutes: false,
  billingTransaction: false,
  // Mapped: users become summaries, the resource loses its own sessions.
  resource: false,
  user: false,
  project: false,
  supervisorUser: false,
  formSubmissions: false,
} as const satisfies Record<keyof UsageSession, boolean>;

const COPIED_SESSION_KEYS = (Object.keys(COPIED_SESSION_FIELDS) as (keyof UsageSession)[]).filter(
  (key) => COPIED_SESSION_FIELDS[key],
);

/**
 * The response of a session for one caller. Copies only the keys the session has, so a redacted view stays redacted.
 * Live events use it with `showBillingFactor: false`, since they reach every viewer alike.
 */
export function toUsageSessionResponse(
  session: UsageSession,
  { showBillingFactor }: UsageSessionResponseOptions,
): UsageSessionResponse {
  const { user, supervisorUser, formSubmissions, project, billingFactor, resource } = session;
  const copied: Partial<Record<keyof UsageSession, unknown>> = {};
  for (const key of COPIED_SESSION_KEYS) {
    if (key in session) copied[key] = session[key];
  }
  return {
    ...(copied as UsageSessionResponse),
    ...(resource === undefined ? {} : { resource: toResourceResponse(resource) }),
    ...(showBillingFactor && 'billingFactor' in session ? { billingFactor } : {}),
    ...(user === undefined ? {} : { user: toUserSummaryRelation(user) }),
    ...(supervisorUser === undefined ? {} : { supervisorUser: toUserSummaryRelation(supervisorUser) }),
    ...(project === undefined ? {} : { project: project && toProjectResponse(project) }),
    ...(formSubmissions === undefined ? {} : { formSubmissions: formSubmissions.map(toFormSubmissionResponse) }),
  };
}

/** The mapper of sessions for one caller: shows the `billingFactor` of each session only if they may see it. */
export function usageSessionResponseFor(viewer: UsageSessionViewer): (session: UsageSession) => UsageSessionResponse {
  return (session) => toUsageSessionResponse(session, { showBillingFactor: canSeeSessionBilling(viewer, session) });
}
