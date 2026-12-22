/* eslint-disable @typescript-eslint/no-explicit-any */
import { readerTimeZoneStub } from '../../reader-time-zone.test-fixture';
import { ResourceListService } from './resource-list.service';

export function registerResourceListServiceFixture() {
  let service: ResourceListService;

  let licenseService: { verifyLicense: jest.Mock };

  let listVisibility: { filterVisible: jest.Mock };

  let websocketService: { sockets: Map<string, any> };

  let attractapService: { findReaderById: jest.Mock };

  let resourceUsageService: {
    getActiveSessions: jest.Mock;
    getActiveSessionsOfUser: jest.Mock;
    canControllResource: jest.Mock;
  };

  let resourceMaintenanceService: {
    getActiveMaintenanceResourceIds: jest.Mock;
    getMaintenanceManagedResourceIds: jest.Mock;
    getActiveMaintenances: jest.Mock;
  };

  let maintenanceRequestService: { getOpenRequests: jest.Mock };

  let resourceHealthService: { listForResources: jest.Mock };

  let resourceFlowsExecutorService: { findButtons: jest.Mock };

  let resourceIntroducersService: { getManyForResources: jest.Mock; canMaintain: jest.Mock };

  function createMockSocket(overrides: Partial<any> = {}): any {
    return {
      id: 'socket-1',
      readerId: 42,
      state: { verifiedUserId: null },
      sendMessage: jest.fn().mockResolvedValue(undefined),
      sendBinaryData: jest.fn(),
      ...overrides,
    };
  }

  function createReaderFixture(overrides: Partial<any> = {}): any {
    return {
      id: 42,
      name: 'Front Door Reader',
      ledBrightness: 128,
      resources: [
        {
          id: 10,
          name: '3D Printer',
          type: 'machine',
          separateUnlockAndUnlatch: true,
          description: 'A printer',
          allowTakeOver: false,
          introducers: [{ user: { username: 'introducer-a', firstName: 'Ina', lastName: 'Tutor' } }],
        },
      ],
      ...overrides,
    };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    service = Object.create(ResourceListService.prototype);

    (service as any).logger = {
      log: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
    (service as any).pendingSends = new Map();
    (service as any).resourceListRevision = 0;

    websocketService = { sockets: new Map() };
    attractapService = { findReaderById: jest.fn() };
    resourceUsageService = {
      canControllResource: jest.fn().mockResolvedValue(false),
      getActiveSessions: jest.fn().mockResolvedValue(new Map([[10, []]])),
      getActiveSessionsOfUser: jest.fn().mockResolvedValue([]),
    };
    resourceMaintenanceService = {
      getActiveMaintenanceResourceIds: jest.fn().mockResolvedValue(new Set()),
      getMaintenanceManagedResourceIds: jest.fn().mockResolvedValue(new Set()),
      getActiveMaintenances: jest.fn().mockResolvedValue([]),
    };
    maintenanceRequestService = { getOpenRequests: jest.fn().mockResolvedValue(new Map()) };
    resourceHealthService = { listForResources: jest.fn().mockResolvedValue(new Map([[10, []]])) };
    resourceFlowsExecutorService = { findButtons: jest.fn().mockResolvedValue([]) };
    resourceIntroducersService = {
      getManyForResources: jest
        .fn()
        .mockResolvedValue(
          new Map([[10, [{ user: { username: 'introducer-a', firstName: 'Ina', lastName: 'Tutor' } }]]]),
        ),
      canMaintain: jest.fn().mockResolvedValue(false),
    };

    (service as any).usersService = {
      findOne: jest.fn(async ({ id }) => ({
        id,
        username: `user-${id}`,
        firstName: id === 1 ? 'Una' : null,
        lastName: id === 1 ? 'User' : null,
      })),
    };
    (service as any).readerTimeZone = readerTimeZoneStub();
    licenseService = { verifyLicense: jest.fn().mockResolvedValue({}) };
    (service as any).licenseService = licenseService;
    // Everybody sees every machine unless a test narrows it.
    listVisibility = { filterVisible: jest.fn(async (_viewer, resourceIds: number[]) => resourceIds) };
    (service as any).listVisibility = listVisibility;
    (service as any).rbacService = { getEffectivePermissions: jest.fn().mockResolvedValue(new Set()) };
    (service as any).maintenanceRequestService = maintenanceRequestService;
    (service as any).settingsService = {
      resolveLanguage: jest.fn(async (locale?: string) => (locale === 'de' ? 'de' : 'en')),
    };
    (service as any).websocketService = websocketService;
    (service as any).attractapService = attractapService;
    (service as any).resourceUsageService = resourceUsageService;
    (service as any).resourceMaintenanceService = resourceMaintenanceService;
    (service as any).resourceHealthService = resourceHealthService;
    (service as any).resourceFlowsExecutorService = resourceFlowsExecutorService;
    (service as any).resourceIntroducersService = resourceIntroducersService;
  });

  afterEach(() => {
    jest.useRealTimers();
  });
  return {
    get service() {
      return service;
    },
    get websocketService() {
      return websocketService;
    },
    get attractapService() {
      return attractapService;
    },
    get licenseService() {
      return licenseService;
    },
    get listVisibility() {
      return listVisibility;
    },
    get resourceUsageService() {
      return resourceUsageService;
    },
    get resourceMaintenanceService() {
      return resourceMaintenanceService;
    },
    get maintenanceRequestService() {
      return maintenanceRequestService;
    },
    get resourceHealthService() {
      return resourceHealthService;
    },
    get resourceFlowsExecutorService() {
      return resourceFlowsExecutorService;
    },
    get resourceIntroducersService() {
      return resourceIntroducersService;
    },
    get createMockSocket() {
      return createMockSocket;
    },
    get createReaderFixture() {
      return createReaderFixture;
    },
  };
}
