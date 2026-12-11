import { randomUUID } from 'node:crypto';
import { projectIdentityAuditEvent } from './audit-policy';
import { IDENTITY_AUDIT_ACTIONS } from './policies/identity';

const project = (action: string, details: Record<string, unknown>, outcome = 'succeeded') =>
  projectIdentityAuditEvent({
    action,
    operationId: randomUUID(),
    outcome,
    actorId: 1,
    authenticationMethod: 'session',
    subjectType: 'identity.user',
    subjectId: 2,
    details,
    request: { ipAddress: '203.0.113.7' },
  });

describe('identity audit policy of the two-factor recovery (ATT-1471)', () => {
  it('lists every recovery action', () => {
    expect(IDENTITY_AUDIT_ACTIONS).toEqual(
      expect.arrayContaining([
        'identity.two_factor_admin_reset',
        'identity.two_factor_admin_reset_requested',
        'identity.two_factor_admin_reset_approved',
        'identity.two_factor_admin_reset_rejected',
        'identity.two_factor_recovery_completed',
        'identity.two_factor_recovery_codes_generated',
        'identity.two_factor_recovery_code_used',
      ]),
    );
  });

  it('keeps a card-tap reset with method, reader, card, reason and approver', () => {
    expect(
      project('two_factor_admin_reset', {
        method: 'card_tap',
        recoveryReason: 'Lost the phone at the hackathon',
        readerId: 12,
        cardId: 34,
        approverId: 3,
      }),
    ).toMatchObject({
      action: 'identity.two_factor_admin_reset',
      outcome: 'succeeded',
      actorId: 1,
      subjectType: 'identity.user',
      subjectId: 2,
      details: {
        method: 'card_tap',
        recoveryReason: 'Lost the phone at the hackathon',
        readerId: 12,
        cardId: 34,
        approverId: 3,
      },
    });
  });

  it.each(['in_person', 'card_tap', 'server_cli'])('accepts the method %s', (method) => {
    expect(project('two_factor_admin_reset', { method, recoveryReason: 'Phone broke today' })).not.toBeNull();
  });

  it.each([
    'self',
    'sso_user',
    'two_factor_not_enabled',
    'user_disabled',
    'after_password_reset',
    'in_person_only',
    'user_not_found',
    'approval_missing',
    'identity_check_missing',
    'approver_not_eligible',
    'request_not_open',
    'no_approver',
  ])('keeps a refusal %s as a failed event instead of dropping it', (refusal) => {
    expect(
      project(
        'two_factor_admin_reset',
        { refusal, method: 'in_person', recoveryReason: 'Phone broke today' },
        'failed',
      ),
    ).toMatchObject({ outcome: 'failed', details: { refusal, method: 'in_person' } });
  });

  it('keeps the request, approval and rejection events with their texts', () => {
    expect(
      project('two_factor_admin_reset_requested', { method: 'in_person', recoveryReason: 'Phone broke today' }),
    ).not.toBeNull();
    expect(project('two_factor_admin_reset_approved', { note: 'Checked in the lab' })).toMatchObject({
      details: { note: 'Checked in the lab' },
    });
    expect(project('two_factor_admin_reset_rejected', { note: 'Not convinced' })).not.toBeNull();
  });

  it('keeps refused approvals and rejections with their refusal', () => {
    for (const action of ['two_factor_admin_reset_approved', 'two_factor_admin_reset_rejected']) {
      expect(project(action, { refusal: 'approver_not_eligible', note: 'I approve myself' }, 'failed')).toMatchObject({
        outcome: 'failed',
        details: { refusal: 'approver_not_eligible' },
      });
    }
    expect(
      project(
        'two_factor_admin_reset_requested',
        { refusal: 'no_approver', method: 'in_person', recoveryReason: 'Phone broke today' },
        'failed',
      ),
    ).toMatchObject({ outcome: 'failed' });
  });

  it('keeps the events without details', () => {
    for (const action of [
      'two_factor_recovery_completed',
      'two_factor_recovery_codes_generated',
      'two_factor_recovery_code_used',
    ]) {
      expect(project(action, {})).toMatchObject({ action: `identity.${action}`, details: {} });
    }
  });

  it('drops an event with an unknown detail key, and one that tries to carry a code', () => {
    expect(project('two_factor_admin_reset', { method: 'in_person', code: 'ABCDE-FGHJK' })).toBeNull();
    expect(project('two_factor_admin_reset', { method: 'in_person', recoveryCode: 'ABCDE-FGHJK' })).toBeNull();
    expect(project('two_factor_recovery_code_used', { code: 'ABCDE-FGHJK' })).toBeNull();
    expect(project('two_factor_admin_reset_approved', { method: 'in_person' })).toBeNull();
  });

  it.each([
    ['an unknown method', { method: 'email' }],
    ['an unknown refusal', { refusal: 'because' }],
    ['a reader id that is not positive', { readerId: 0 }],
    ['a card id that is a string', { cardId: '34' }],
    ['an approver id that is a float', { approverId: 1.5 }],
    ['a reason with a line break', { recoveryReason: 'first\nsecond' }],
    ['an empty reason', { recoveryReason: '' }],
    ['a reason over 600 characters', { recoveryReason: 'x'.repeat(601) }],
  ])('drops an event with %s', (_name, details) => {
    expect(project('two_factor_admin_reset', details)).toBeNull();
  });

  it('keeps a reason that was fitted to the limit', () => {
    expect(project('two_factor_admin_reset', { recoveryReason: `${'x'.repeat(597)}...` })).not.toBeNull();
  });

  it('does not take recovery-only keys on other identity actions', () => {
    expect(project('two_factor_enabled', { method: 'in_person' })).toBeNull();
    expect(project('login', { refusal: 'self' })).toBeNull();
  });
});
