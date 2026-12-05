import type { UsageSession } from '@attraccess/application-models';
import {
  canSeeSessionBilling,
  toUsageSessionResponse,
  usageSessionResponseFor,
  type UsageSessionViewer,
} from './usage-session-response';
import { expectOnlyUserSummaries, sessionWithPrivateUsers } from './usage-session-response.test-fixture';

const viewer = (id: number, ...permissions: string[]): UsageSessionViewer => ({
  id,
  effectivePermissions: new Set(permissions) as UsageSessionViewer['effectivePermissions'],
});

/** ATT-1449: usage-session responses must not carry other users' private account data. */
describe('usage session response', () => {
  it('reduces every embedded user to the summary, for every caller including the user themselves', () => {
    const session = sessionWithPrivateUsers();
    for (const caller of [viewer(2), viewer(8), viewer(1, 'billing.manage', 'users.manage', 'resources.update')]) {
      const paths = expectOnlyUserSummaries(usageSessionResponseFor(caller)(session));
      expect(paths).toEqual(['$.user', '$.supervisorUser', '$.project.owner', '$.formSubmissions[0].user']);
    }
  });

  it('keeps the summary fields and the machine rates', () => {
    const response = toUsageSessionResponse(sessionWithPrivateUsers(), { showBillingFactor: false });

    expect(response.user).toEqual({
      id: 2,
      username: 'user-2',
      firstName: 'First 2',
      lastName: 'Last 2',
      isDeleted: false,
    });
    expect(response).toMatchObject({
      sessionDurationCreditsPerMinute: 5,
      creditsPerUsage: 10,
      meterRates: [{ meterId: 1, name: 'Energy', creditsPerUnit: 4 }],
      project: { id: 9, name: 'Thesis', owner: { id: 4, username: 'user-4' } },
    });
  });

  it('never carries the bill or the warning bookkeeping', () => {
    for (const showBillingFactor of [true, false]) {
      const response = toUsageSessionResponse(sessionWithPrivateUsers(), { showBillingFactor });
      expect(response).not.toHaveProperty('billingTransaction');
      expect(response).not.toHaveProperty('autoEndWarnedOffsetMinutes');
    }
  });

  it('leaves the billingFactor key out when it is withheld, and keeps the null of a legacy session when shown', () => {
    expect(toUsageSessionResponse(sessionWithPrivateUsers(), { showBillingFactor: false })).not.toHaveProperty(
      'billingFactor',
    );
    expect(toUsageSessionResponse(sessionWithPrivateUsers(), { showBillingFactor: true }).billingFactor).toBe(80);
    const legacy = toUsageSessionResponse(sessionWithPrivateUsers({ billingFactor: null }), {
      showBillingFactor: true,
    });
    expect(legacy).toHaveProperty('billingFactor', null);
  });

  it('keeps a redacted view redacted and absent relations absent', () => {
    const redacted = {
      id: 10,
      resourceId: 1,
      usageAction: 'usage',
      startTime: new Date(0),
      sessionStartTime: null,
      endTime: null,
    } as unknown as UsageSession;

    expect(usageSessionResponseFor(viewer(1, 'billing.manage'))(redacted)).toEqual(redacted);
  });

  it('copies only the allowed session fields, so a new private field on the session does not reach callers', () => {
    const session = { ...sessionWithPrivateUsers(), privateNote: 'secret', ownerCreditBalance: 4242 } as UsageSession;
    const response = toUsageSessionResponse(session, { showBillingFactor: true });

    expect(response).not.toHaveProperty('privateNote');
    expect(response).not.toHaveProperty('ownerCreditBalance');

    expect(Object.keys(response).sort()).toEqual(
      [
        'attributedOperatingDurationInMinutes',
        'autoEndAt',
        'billingFactor',
        'creditsPerUsage',
        'endNotes',
        'endTime',
        'estimatedDurationMinutes',
        'formSubmissions',
        'id',
        'isFinalized',
        'lifecyclePending',
        'maxAutoEndAt',
        'meterRates',
        'operatingDurationCreditsPerMinute',
        'previousUsageId',
        'project',
        'projectId',
        'projectSwitchCharging',
        'resourceId',
        'sessionDurationCreditsPerMinute',
        'sessionStartTime',
        'startNotes',
        'startTime',
        'supervisorUser',
        'supervisorUserId',
        'usageAction',
        'usageInMinutes',
        'user',
        'userId',
      ].sort(),
    );
  });

  it('drops the sessions and introductions of the embedded resource, which would carry other users unmapped', () => {
    const resource = {
      id: 1,
      name: 'Laser',
      usages: [sessionWithPrivateUsers({ id: 11, userId: 6, user: undefined })],
      introductions: [],
    } as unknown as NonNullable<UsageSession['resource']>;

    const response = toUsageSessionResponse(sessionWithPrivateUsers({ resource }), { showBillingFactor: false });

    expect(response.resource).toEqual({ id: 1, name: 'Laser' });
  });

  it('keeps a deleted user null', () => {
    const response = toUsageSessionResponse(sessionWithPrivateUsers({ user: null, supervisorUser: null }), {
      showBillingFactor: false,
    });
    expect(response).toMatchObject({ user: null, supervisorUser: null });
  });

  describe('who sees the session billingFactor', () => {
    const session = sessionWithPrivateUsers();

    it.each([
      ['the session user', viewer(2)],
      ['a billing reader', viewer(8, 'billing.read')],
      ['a billing manager', viewer(8, 'billing.manage')],
      ['a resource manager', viewer(8, 'resources.update')],
      ['an access manager', viewer(8, 'resources.access.manage')],
    ])('%s does', (_name, caller) => {
      expect(canSeeSessionBilling(caller, session)).toBe(true);
      expect(usageSessionResponseFor(caller)(session).billingFactor).toBe(80);
    });

    it.each([
      ['an ordinary viewer', viewer(8)],
      ['a user reader', viewer(8, 'users.read')],
      ['a user manager', viewer(8, 'users.manage')],
      ['a viewer without permissions', { id: 8 }],
    ])('%s does not', (_name, caller) => {
      expect(canSeeSessionBilling(caller, session)).toBe(false);
      expect(usageSessionResponseFor(caller)(session)).not.toHaveProperty('billingFactor');
    });

    it('nobody counts as the user of a session whose user was deleted', () => {
      expect(canSeeSessionBilling(viewer(2), { userId: null })).toBe(false);
    });
  });
});
