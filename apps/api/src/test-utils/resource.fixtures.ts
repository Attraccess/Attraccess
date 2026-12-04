import { Resource } from '@attraccess/database-entities';
import { DocumentationType, ResourceType, SupervisionMode } from '@attraccess/application-models';

export function createMockResource(overrides: Partial<Resource> = {}): Resource {
  const now = new Date();
  const base: Resource = {
    id: 1,
    name: 'Test Resource',
    type: ResourceType.Machine,
    separateUnlockAndUnlatch: false,
    accessOnly: false,
    description: 'Test Description',
    imageFilename: null,
    documentationType: DocumentationType.MARKDOWN,
    documentationMarkdown: '# Test Documentation\n\nThis is a test documentation.',
    documentationUrl: null,
    allowTakeOver: false,
    maxParallelSessions: 1,
    healthNotificationGracePeriodSeconds: 60,
    retrainingMaxAgeDays: null,
    retrainingMaxInactivityDays: null,
    retrainingBlocksAccess: false,
    supervisionMode: SupervisionMode.INTRODUCTION_REQUIRED,
    supervisedUsagesUntilIntroduction: null,
    autoIntroductionTarget: null,
    autoIntroductionGroupId: null,
    autoIntroductionGroup: null,
    metadata: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    introductions: [],
    usages: [],
    operatingIntervals: [],
    introducers: [],
    groups: [],
    flowNodes: [],
    flowEdges: [],
    flowVariables: [],
    attractapReaders: [],
    maintenances: [],
    maintenanceSchedules: [],
    billingConfigurations: [],
    forms: [],
  };

  return { ...base, ...overrides } as Resource;
}
