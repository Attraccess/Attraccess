import { Resource, ResourceType, SupervisionMode } from '@attraccess/react-query-client';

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
