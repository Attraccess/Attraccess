import { randomUUID } from 'node:crypto';
import { projectIdentityAuditEvent } from './audit-policy';

describe('identity audit policy', () => {
  it('projects an anonymous login with bounded request metadata', () => {
    expect(
      projectIdentityAuditEvent({
        action: 'login',
        operationId: randomUUID(),
        outcome: 'failed',
        details: { reason: 'invalid_credentials' },
        request: { ipAddress: '203.0.113.7', userAgent: 'Attraccess/1.0' },
      }),
    ).toEqual({
      action: 'identity.login',
      operationId: expect.any(String),
      outcome: 'failed',
      actorId: null,
      authenticationMethod: null,
      apiTokenId: null,
      subjectType: 'identity.user',
      subjectId: null,
      details: { reason: 'invalid_credentials' },
      ipAddress: '203.0.113.7',
      userAgent: 'Attraccess/1.0',
    });
  });

  it('projects a verification email resend', () => {
    expect(
      projectIdentityAuditEvent({
        action: 'verification_email_resent',
        operationId: randomUUID(),
        outcome: 'failed',
        details: { reason: 'rate_limited' },
        request: { ipAddress: '203.0.113.7' },
      }),
    ).toMatchObject({
      action: 'identity.verification_email_resent',
      outcome: 'failed',
      actorId: null,
      subjectId: null,
      details: { reason: 'rate_limited' },
      ipAddress: '203.0.113.7',
    });
  });

  it('drops a verification email resend carrying unexpected details', () => {
    expect(
      projectIdentityAuditEvent({
        action: 'verification_email_resent',
        operationId: randomUUID(),
        outcome: 'failed',
        details: { reason: 'rate_limited', email: 'a@example.com' },
        request: { ipAddress: '203.0.113.7' },
      }),
    ).toBeNull();
  });

  it('retains events with oversized client metadata', () => {
    expect(
      projectIdentityAuditEvent({
        action: 'login',
        operationId: randomUUID(),
        outcome: 'failed',
        details: { reason: 'invalid_credentials' },
        request: { ipAddress: 'not-an-ip', userAgent: 'a'.repeat(513) },
      }),
    ).toMatchObject({
      action: 'identity.login',
      ipAddress: null,
      userAgent: 'a'.repeat(512),
    });
  });

  it('omits malformed IP addresses without dropping the event', () => {
    for (const ipAddress of ['999.999.999.999', 'deadbeef', ':']) {
      expect(
        projectIdentityAuditEvent({
          action: 'login',
          operationId: randomUUID(),
          outcome: 'failed',
          details: { reason: 'invalid_credentials' },
          request: { ipAddress },
        }),
      ).toMatchObject({ action: 'identity.login', ipAddress: null });
    }
  });

  it('rejects secrets and arbitrary identity details', () => {
    const event = {
      action: 'login' as const,
      operationId: randomUUID(),
      outcome: 'failed' as const,
      details: { reason: 'invalid_credentials', password: 'not-stored' },
    };
    expect(projectIdentityAuditEvent(event)).toBeNull();
  });

  it('projects safe password policy snapshots with an override role', () => {
    expect(
      projectIdentityAuditEvent({
        action: 'password_policy_override_updated',
        operationId: randomUUID(),
        outcome: 'succeeded',
        subjectType: 'identity.password_policy',
        subjectId: 1,
        details: {
          role: '24-hour-access',
          before: JSON.stringify({ role: '24-hour-access', minLength: 12, requireDigit: null }),
          after: JSON.stringify({ role: '24-hour-access', minLength: 16, requireDigit: true }),
          field: 'minLength',
        },
      }),
    ).toMatchObject({
      action: 'identity.password_policy_override_updated',
      subjectType: 'identity.password_policy',
      details: { role: '24-hour-access' },
    });
  });

  it('rejects password policy snapshots with unapproved fields and invalid values', () => {
    for (const snapshot of [
      { unapprovedBoolean: true },
      { unapprovedNumber: 1 },
      { minLength: 7 },
      { minZxcvbnScore: 5 },
      { requireDigit: 1 },
    ]) {
      expect(
        projectIdentityAuditEvent({
          action: 'password_policy_updated',
          operationId: randomUUID(),
          outcome: 'succeeded',
          details: { before: JSON.stringify(snapshot), field: 'minLength' },
        }),
      ).toBeNull();
    }
  });

  it('accepts long role keys generated after collisions', () => {
    const role = `${'a'.repeat(80)}-2`;
    expect(
      projectIdentityAuditEvent({
        action: 'role_created',
        operationId: randomUUID(),
        outcome: 'succeeded',
        subjectType: 'identity.role',
        subjectId: 1,
        details: { role },
      }),
    ).toMatchObject({ details: { role } });
  });

  it('retains API-token attribution for an authenticated actor', () => {
    expect(
      projectIdentityAuditEvent({
        action: 'user_updated',
        operationId: randomUUID(),
        outcome: 'succeeded',
        actorId: 7,
        authenticationMethod: 'api-token',
        apiTokenId: 19,
        subjectId: 4,
        details: { field: 'email' },
      }),
    ).toMatchObject({ actorId: 7, authenticationMethod: 'api-token', apiTokenId: 19 });
  });

  it('accepts a name change as user_updated with field name, and no other unknown field', () => {
    const nameUpdate = (field: string) =>
      projectIdentityAuditEvent({
        action: 'user_updated',
        operationId: randomUUID(),
        outcome: 'succeeded',
        actorId: 7,
        authenticationMethod: 'session',
        subjectId: 4,
        details: { field },
      });

    expect(nameUpdate('name')).toMatchObject({ action: 'identity.user_updated', details: { field: 'name' } });
    expect(nameUpdate('firstName')).toBeNull();
  });

  it('projects a two-factor policy change with the old and the new policy', () => {
    const event = (after: object) => ({
      action: 'two_factor_policy_updated',
      operationId: randomUUID(),
      outcome: 'succeeded',
      subjectType: 'identity.two_factor_policy',
      details: { before: JSON.stringify({ twoFactorPolicy: 'optional' }), after: JSON.stringify(after) },
    });
    expect(projectIdentityAuditEvent(event({ twoFactorPolicy: 'required_for_all' }))).toMatchObject({
      action: 'identity.two_factor_policy_updated',
      subjectType: 'identity.two_factor_policy',
      details: { after: JSON.stringify({ twoFactorPolicy: 'required_for_all' }) },
    });
    expect(projectIdentityAuditEvent(event({ twoFactorPolicy: 'anything else' }))).toBeNull();
  });

  it('projects a failed identity check with its method and reason, never with what was typed', () => {
    const event = (details: object) => ({
      action: 'identity_check',
      operationId: randomUUID(),
      outcome: 'failed',
      subjectId: 7,
      details: { method: 'password', reason: 'invalid_credentials', ...details },
    });
    expect(projectIdentityAuditEvent(event({}))).toMatchObject({
      action: 'identity.identity_check',
      outcome: 'failed',
      details: { method: 'password', reason: 'invalid_credentials' },
    });
    expect(projectIdentityAuditEvent(event({ method: 'sso', reason: 'sso_mismatch', providerId: 1 }))).not.toBeNull();
    expect(projectIdentityAuditEvent(event({ currentPassword: 'typed' }))).toBeNull();
  });

  it('projects a disconnect from single sign-on with the provider and what happened to the roles', () => {
    const event = (details: object) => ({
      action: 'user_sso_disconnected',
      operationId: randomUUID(),
      outcome: 'succeeded',
      actorId: 1,
      authenticationMethod: 'session',
      subjectType: 'identity.user',
      subjectId: 7,
      details,
    });
    expect(projectIdentityAuditEvent(event({ providerId: 5 }))).toMatchObject({
      action: 'identity.user_sso_disconnected',
      details: { providerId: 5 },
    });
    const withRoles = { providerId: 5, roleHandling: 'delete', administratorKept: 'yes' };
    expect(projectIdentityAuditEvent(event(withRoles))).toMatchObject({ details: withRoles });
    expect(projectIdentityAuditEvent(event({ ...withRoles, roleHandling: 'member' }))).toBeNull();
    expect(projectIdentityAuditEvent(event({ ...withRoles, administratorKept: 'Ada' }))).toBeNull();
    expect(projectIdentityAuditEvent(event({ providerId: 5, ssoSubject: 'subject' }))).toBeNull();
  });
});
