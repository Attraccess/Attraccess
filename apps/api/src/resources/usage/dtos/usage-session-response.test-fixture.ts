import { ResourceFormAction, ResourceUsageAction, type UsageSession } from '@attraccess/application-models';
import { privateUser } from '../../../users-and-auth/users/user-summary.test-fixture';

export {
  USER_SUMMARY_KEYS,
  expectOnlyUserSummaries,
  privateUser,
} from '../../../users-and-auth/users/user-summary.test-fixture';

/**
 * A running session of user 2 with every relation that embeds a user: the user, the supervisor (3), the project
 * owner (4), a form submitter (5), and the bill.
 */
export function sessionWithPrivateUsers(overrides: Partial<UsageSession> = {}): UsageSession {
  return {
    id: 10,
    usageAction: ResourceUsageAction.Usage,
    resourceId: 1,
    userId: 2,
    startTime: new Date('2026-09-28T10:00:00Z'),
    startNotes: null,
    endTime: null,
    endNotes: null,
    usageInMinutes: -1,
    projectId: 9,
    previousUsageId: null,
    projectSwitchCharging: null,
    sessionStartTime: null,
    isFinalized: true,
    lifecyclePending: false,
    supervisorUserId: 3,
    sessionDurationCreditsPerMinute: 5,
    operatingDurationCreditsPerMinute: null,
    creditsPerUsage: 10,
    billingFactor: 80,
    meterRates: [{ meterId: 1, name: 'Energy', creditsPerUnit: 4 }],
    attributedOperatingDurationInMinutes: null,
    autoEndAt: null,
    maxAutoEndAt: null,
    estimatedDurationMinutes: null,
    autoEndWarnedOffsetMinutes: null,
    user: privateUser(2),
    supervisorUser: privateUser(3),
    project: {
      id: 9,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      archivedAt: null,
      name: 'Thesis',
      description: null,
      logo: null,
      owner: privateUser(4),
    },
    formSubmissions: [
      {
        id: 1,
        formId: 11,
        data: {},
        createdAt: new Date('2026-09-28T10:00:00Z'),
        updatedAt: new Date('2026-09-28T10:00:00Z'),
        userId: 5,
        resourceUsageId: 10,
        action: ResourceFormAction.START,
        user: privateUser(5),
      },
    ],
    billingTransaction: {
      id: 1,
      userId: 2,
      amount: 0,
      resourceUsageId: 10,
    } as UsageSession['billingTransaction'],
    ...overrides,
  };
}
