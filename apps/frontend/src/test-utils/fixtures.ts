import { Resource, ResourceType, SupervisionMode } from '@attraccess/react-query-client';
import type { FailedSessionEndAction } from '@attraccess/react-query-client';

/**
 * Creates a mock resource with the given overrides
 */
export function createMockResource(overrides?: Partial<Resource>): Resource {
  return {
    id: 1,
    type: ResourceType.MACHINE,
    separateUnlockAndUnlatch: false,
    accessOnly: false,
    name: 'Test Resource',
    description: 'Test Description',
    imageFilename: 'test.jpg',
    allowTakeOver: false,
    askMaintenanceCheckOnSessionEnd: true,
    // Not the enum itself: tests mock the client with only what they need of it.
    failedSessionEndAction: 'request-maintenance' as FailedSessionEndAction,
    healthNotificationGracePeriodSeconds: 60,
    maxParallelSessions: 1,
    maxSessionDurationMinutes: null,
    requireSessionDurationEstimate: false,
    defaultSessionDurationEstimateMinutes: null,
    retrainingMaxAgeDays: null,
    retrainingMaxInactivityDays: null,
    retrainingBlocksAccess: false,
    supervisionMode: SupervisionMode.INTRODUCTION_REQUIRED,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    groups: [],
    deletedAt: null,
    forms: [],
    ...overrides,
  };
}
