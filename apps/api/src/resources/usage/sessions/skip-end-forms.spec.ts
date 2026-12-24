// Ending somebody else's session without its end forms (ATT-831).
import { randomUUID } from 'node:crypto';
import { ResourceFormAction } from '@attraccess/application-models';
import type { UsageSessionUser } from '@attraccess/application-models';
import { projectResourceAuditEvent } from '../../../audit/policies/resources';
import { NotAllowedToEndSessionError } from '../errors/not-allowed-to-end-session.error';
import { OwnSessionFormRequiredError } from '../errors/own-session-form-required.error';
import { arrangeIntroducedUser, InMemoryUsageScope, runningSession } from './fixtures/arrangements.test-fixture';

describe('Skipping the end forms', () => {
  let scope: InMemoryUsageScope;
  let owner: UsageSessionUser;
  const admin = { id: 2, username: 'admin', effectivePermissions: new Set(['resources.update']) } as UsageSessionUser;
  const supervisor = { id: 3, username: 'supervisor' } as UsageSessionUser;

  const endedAudit = () =>
    scope.audit.record.mock.calls.map(([event]) => event).find(({ action }) => action === 'usage_session.ended');
  const skip = (user: UsageSessionUser) => scope.service.endSession(1, user, { usageId: 1, skipForms: true });

  beforeEach(async () => {
    ({ scope, user: owner } = await arrangeIntroducedUser());
    scope.store.addUser(admin);
    scope.store.addUser(supervisor);
    scope.forms.requiresForms.mockResolvedValue(true);
    scope.forms.prepareRequiredSubmissions.mockRejectedValue(new Error('form missing'));
  });

  it.each([
    ['somebody who manages the machine', admin],
    ['the supervisor of the session', supervisor],
  ])('lets %s end the session, and records it', async (_who, user) => {
    runningSession(scope, { id: 1, userId: owner.id, supervisorUserId: supervisor.id });

    expect(await skip(user)).toMatchObject({ id: 1, endTime: expect.any(Date) });

    expect(scope.forms.requiresForms).toHaveBeenCalledWith(1, ResourceFormAction.END, expect.anything());
    expect(scope.forms.prepareRequiredSubmissions).not.toHaveBeenCalled();
    const { action, subject, details } = endedAudit();
    expect(details).toMatchObject({ formSkipped: 'yes' });
    // An event the policy does not accept is dropped without an error.
    const stored = { action, operationId: randomUUID(), actorId: user.id, subjectId: subject.id, details };
    expect(projectResourceAuditEvent(stored)).toEqual(stored);
  });

  it('records nothing when no form was required', async () => {
    runningSession(scope, { id: 1, userId: owner.id });
    scope.forms.requiresForms.mockResolvedValue(false);

    await skip(admin);

    expect(JSON.stringify(endedAudit())).not.toContain('formSkipped');
  });

  it('refuses for the own session, also for people who manage the machine', async () => {
    runningSession(scope, { id: 1, userId: admin.id });

    const error = await skip(admin).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OwnSessionFormRequiredError);
    expect((error as OwnSessionFormRequiredError).getResponse()).toMatchObject({ code: 'OWN_SESSION_FORM_REQUIRED' });
    expect(scope.store.sessionById(1)).toMatchObject({ endTime: null });
  });

  it('refuses people who may not end the session at all', async () => {
    runningSession(scope, { id: 1, userId: owner.id });
    const stranger = { id: 4, username: 'stranger' } as UsageSessionUser;
    scope.store.addUser(stranger);

    await expect(skip(stranger)).rejects.toBeInstanceOf(NotAllowedToEndSessionError);
  });
});
