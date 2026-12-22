import { identityAuditEvent } from '../../../audit/policies/identity';
import type { AuditDetails, AuditOrigin } from '../../../audit/recorder/audit-event';

/** The audit event of a failed identity check. Passed checks are covered by the event of the change they allow. */
export const failedIdentityCheckEvent = (
  userId: number,
  origin: AuditOrigin,
  method: 'password' | 'passkey' | 'sso',
  reason:
    | 'invalid_credentials'
    | 'invalid_input'
    | 'account_locked'
    | 'two_factor_required'
    | 'two_factor_invalid'
    | 'sso_mismatch'
    | 'sso_failed',
  details: AuditDetails = {},
) => identityAuditEvent('identity_check', origin, { id: userId }, { method, reason, ...details }, 'failed');
