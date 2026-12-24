import { AUTOMATIC_CLAIM_FAILED } from '../../../backend/commissioning/sessions/claim-failure';
import { CommissioningSession } from '../api/client';

export interface CommissioningModalProps {
  isOpen: boolean;
  session: CommissioningSession | null;
  onOpenChange: (isOpen: boolean) => void;
  onConfigure?: (controllerId: number) => void;
}

export function sessionStep(session: CommissioningSession | null): number {
  if (!session) return 0;
  if (session.state === 'awaiting_identity_confirmation') return 2;
  return ['awaiting_delivery', 'delivering', 'awaiting_codesys_confirmation', 'delivery_failed'].includes(session.state)
    ? 2
    : 3;
}

export const DEFAULT_SSH = { username: 'root', password: 'wago' };

export interface SshCredentials {
  username: string;
  password: string;
  custom: boolean;
}

/** Custom credentials start empty; switching back restores the factory login. */
export function sshCredentials(custom: boolean): SshCredentials {
  return custom ? { username: '', password: '', custom } : { ...DEFAULT_SSH, custom };
}

export function canInstall(session: CommissioningSession) {
  return (
    !session.runtimeRecoveryAvailable &&
    // An identity refusal (model, firmware, server baseline) cannot pass on retry: only a new session can.
    !(session.state === 'delivery_failed' && session.deliveryRetryable === false) &&
    !['starting', 'started', 'recovery_required', 'recovering'].includes(session.dockerProvisionState ?? '') &&
    ['awaiting_delivery', 'delivery_failed', 'awaiting_codesys_confirmation'].includes(session.state)
  );
}

export function canRecover(session: CommissioningSession) {
  return session.runtimeRecoveryAvailable === true;
}

/**
 * What the operator does after a failed session: clean up what was installed, start a new session (the controller
 * refused before anything changed), or retry this one. The step heading and the failure details both follow it.
 */
export function failureNextStep(session: CommissioningSession): 'cleanup' | 'newSession' | 'retry' {
  if (canRecover(session) || session.dockerProvisionState) return 'cleanup';
  return session.deliveryRetryable === false ? 'newSession' : 'retry';
}

/** The controller did not connect in time: its enrollment can no longer be used and the server stopped claiming. */
export function isEnrollmentExpired(session: CommissioningSession, now = Date.now()) {
  return (
    session.state === 'awaiting_discovery' &&
    (!session.enrollmentExpiresAt || Date.parse(session.enrollmentExpiresAt) <= now)
  );
}

/** The automatic claim failed, but the server repeats it by itself until the enrollment expires. */
export function isClaimRetryPending(session: CommissioningSession, now = Date.now()) {
  return (
    session.state === 'awaiting_discovery' &&
    session.failureReason === AUTOMATIC_CLAIM_FAILED &&
    !isEnrollmentExpired(session, now)
  );
}

/**
 * The claim stopped after the permanent credentials may have been sent. The saved step says how to recover; a failed
 * recovery saves a reason of its own instead.
 */
export function isClaimInterrupted(session: CommissioningSession) {
  return (
    session.state === 'claim_interrupted' &&
    (!session.failureReason || session.failureReason === AUTOMATIC_CLAIM_FAILED)
  );
}

/** Setup does not go on without the operator. A claim that the server repeats by itself needs nobody. */
export function needsOperator(session: CommissioningSession, now = Date.now()) {
  if (isEnrollmentExpired(session, now) || isClaimInterrupted(session)) return true;
  return Boolean(session.failureReason) && !isClaimRetryPending(session, now);
}

/** A delivered runtime whose enrollment ran out before the controller connected can be enrolled again. */
export function canRestartEnrollment(session: CommissioningSession, now = Date.now()) {
  return session.runtimeRecoveryAvailable === true && isEnrollmentExpired(session, now);
}

export function latestCommissioningSession(...candidates: Array<CommissioningSession | null | undefined>) {
  return candidates.reduce<CommissioningSession | null>((latest, candidate) => {
    if (!candidate) return latest;
    if (!latest || (Date.parse(candidate.updatedAt) || 0) > (Date.parse(latest.updatedAt) || 0)) return candidate;
    return latest;
  }, null);
}

export function parseActivityLog(auditLog: string): Array<{ at: string; event: string }> {
  try {
    const entries = JSON.parse(auditLog) as Array<{ at?: unknown; event?: unknown }>;
    return entries
      .filter(
        (entry): entry is { at: string; event: string } =>
          typeof entry.at === 'string' && typeof entry.event === 'string',
      )
      .slice(-5);
  } catch {
    return [];
  }
}

export function formatActivity(event: string): string {
  return event.replace(/^progress: /, '').replaceAll('_', ' ');
}
