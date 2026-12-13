import type {
  PluginAuditContext,
  PluginAuditReceipt,
  PluginAuditDomainDeclaration,
  PluginAuditPrincipal,
} from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { type ReservationActor, auditPrincipal } from './actor';

export type ReservationAuditAction =
  | 'created'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'ended_early'
  | 'changed'
  | 'change_requested'
  | 'change_approved'
  | 'change_rejected'
  | 'change_withdrawn'
  | 'change_closed'
  | 'no_show'
  | 'expired'
  | 'override_start'
  | 'settings_changed'
  | 'feed_created'
  | 'feed_revoked';

const RETRY_DELAYS_MS = [0, 100, 300, 800] as const;

export type AuditSubject = 'reservation' | 'resource' | 'feed' | 'global';
export type AuditDetails = Record<string, string | number | boolean | null>;

const reservationDetails = {
  resourceId: { type: 'number', integer: true, min: 1 },
  holderUserId: { type: 'number', integer: true, min: 1 },
  byManager: { type: 'boolean' },
  reason: { type: 'string', maxLength: 500 },
  bulk: { type: 'boolean' },
  /** Done at an Attractap reader. */
  viaReader: { type: 'boolean' },
} as const;

const utcTime = { type: 'string', maxLength: 30 } as const;
/** Changes also record both times (ISO 8601, UTC). */
const changeDetails = {
  ...reservationDetails,
  oldStart: utcTime,
  oldEnd: utcTime,
  newStart: utcTime,
  newEnd: utcTime,
  /** Whether the note changed too; its text never goes to the log. */
  noteChanged: { type: 'boolean' },
} as const;

const reservationAction = (action: ReservationAuditAction) => ({
  action: `reservations.${action}`,
  subjectTypes: ['reservations.reservation'],
  details: reservationDetails,
});

const changeAction = (action: ReservationAuditAction) => ({ ...reservationAction(action), details: changeDetails });

export const auditSubjectOf = (booking: { resourceId: number; userId: number }) => ({
  resourceId: booking.resourceId,
  holderUserId: booking.userId,
});

/** Old and new time of a change request, for the audit log. */
export const changeTimes = (request: { oldStartTime: Date; oldEndTime: Date; startTime: Date; endTime: Date }) => ({
  oldStart: request.oldStartTime.toISOString(),
  oldEnd: request.oldEndTime.toISOString(),
  newStart: request.startTime.toISOString(),
  newEnd: request.endTime.toISOString(),
});

/** Registered through `PluginBackendModule.auditDomains`; the host rejects anything not declared here. */
export const RESERVATIONS_AUDIT_DOMAIN: PluginAuditDomainDeclaration = {
  domain: 'reservations',
  labels: { en: 'Reservations', de: 'Reservierungen' },
  actions: [
    reservationAction('created'),
    reservationAction('approved'),
    reservationAction('rejected'),
    reservationAction('cancelled'),
    reservationAction('ended_early'),
    changeAction('changed'),
    changeAction('change_requested'),
    changeAction('change_approved'),
    changeAction('change_rejected'),
    changeAction('change_withdrawn'),
    changeAction('change_closed'),
    reservationAction('no_show'),
    reservationAction('expired'),
    reservationAction('override_start'),
    {
      action: 'reservations.settings_changed',
      subjectTypes: ['reservations.resource', 'reservations.global'],
      details: {
        enabled: { type: 'boolean' },
        changedFields: { type: 'string', pattern: '[a-zA-Z0-9,]{0,400}', maxLength: 400 },
        cancelledBookings: { type: 'number', integer: true, min: 0 },
      },
    },
    {
      action: 'reservations.feed_created',
      subjectTypes: ['reservations.feed'],
      details: { feedName: { type: 'string', maxLength: 120 } },
    },
    {
      action: 'reservations.feed_revoked',
      subjectTypes: ['reservations.feed'],
      details: { feedName: { type: 'string', maxLength: 120 } },
    },
  ],
};

/** Best-effort audit writer: a failing audit backend never fails the user's action. */
export class ReservationAudit {
  constructor(
    private readonly audit: PluginAuditContext | undefined,
    private readonly logger?: { warn(message: string): void },
  ) {}

  /** Principal for scheduler-driven actions without a request (attributed to the affected user). */
  static systemPrincipal(userId: number): PluginAuditPrincipal {
    return { userId, authenticationMethod: 'session' };
  }

  async record(
    action: ReservationAuditAction,
    principal: PluginAuditPrincipal | ReservationActor,
    subject: { type: AuditSubject; id: number },
    details: AuditDetails = {},
  ): Promise<void> {
    if (!this.audit) return;
    // The host validates detail values against the declared types, and a null never matches one: leave empty
    // details out instead of losing the whole entry.
    const operationId = randomUUID();
    const present = Object.fromEntries(
      Object.entries(details).filter(([, value]) => value !== null && value !== undefined),
    );
    if (subject.type === 'reservation' && 'viaReader' in principal && principal.viaReader) present.viaReader = true;
    try {
      // The host's audit store gives up after a few milliseconds when the database is busy and answers `unavailable`:
      // that is transient, so try again a few times before giving up.
      let receipt: PluginAuditReceipt | undefined;
      for (const delayMs of RETRY_DELAYS_MS) {
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
        receipt = await this.audit.record({
          action: `reservations.${action}`,
          operationId,
          // Only the audit fields: request actors also carry their permissions, which do not belong in the log.
          principal: auditPrincipal(principal),
          outcome: 'succeeded',
          subject: { type: `reservations.${subject.type}`, id: subject.id },
          details: present,
        });
        if (receipt?.status === 'recorded') return;
      }
      this.logger?.warn(`audit ${action} was not recorded (${receipt?.status})`);
    } catch (error) {
      this.logger?.warn(`audit ${action} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
