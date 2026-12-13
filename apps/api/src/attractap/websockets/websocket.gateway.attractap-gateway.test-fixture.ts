import { AUDIT_RECORDER } from '../../audit/recorder/audit-event';
import { ReaderTimeZoneService } from './reader-time-zone.service';
import { readerTimeZoneStub } from './reader-time-zone.test-fixture';
import { Test, TestingModule } from '@nestjs/testing';
import { Provider } from '@nestjs/common';
import { SettingsService } from '../../settings/settings.service';

import { BillingService } from '../../billing/charges/billing.service';
import { SumUpService } from '../../billing/sumup/sumup.service';
import { LicenseService } from '../../license/license.service';
import { WS_METRICS } from '../../metrics/definitions/tokens';
import { MetricsService } from '../../metrics/metrics.service';
import { MetricsToggleService } from '../../metrics/settings/metrics-toggle.service';
import { ProjectsService } from '../../projects/projects.service';
import { ResourceFlowsExecutorService } from '../../resources/flows/execution/resource-flows-executor.service';
import { ResourceFlowsService } from '../../resources/flows/resource-flows.service';
import { ResourceFormsService } from '../../resources/forms/forms.service';
import { ResourceHealthService } from '../../resources/health/resource-health.service';
import { ResourceIntroducersService } from '../../resources/introducers/resourceIntroducers.service';
import { ResourceIntroductionsService } from '../../resources/introductions/resouceIntroductions.service';
import { ResourceMaintenanceService } from '../../resources/maintenances/maintenance.service';
import { MeterPrices } from '../../resources/metering/meter-prices';
import { ResourceMeteringService } from '../../resources/metering/resource-metering.service';
import { ResourceOperatingAttributionService } from '../../resources/operating-intervals/resource-operating-attribution.service';
import { SupervisionService } from '../../resources/supervision/supervision.service';
import { ResourceUsageService } from '../../resources/usage/sessions/resource-usage.service';
import { RbacService } from '../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../users-and-auth/users/users.service';
import { AttractapService } from '../attractap.service';
import { ATTRACTAP_RESOURCE_READS } from '../reader-resource-reads.port';
import { AttractapFirmwareService } from '../firmware.service';
import { AttractapAuthHandler } from './handlers/auth/auth.handler';
import { AttractapBillingHandler } from './handlers/billing/billing.handler';
import { ReaderCostService } from './handlers/billing/reader-cost.service';
import { ReaderPricesService } from './handlers/billing/reader-prices.service';
import { ReaderTopUpsService } from './handlers/billing/reader-top-ups.service';
import { CardConversationService } from './card-conversation.service';
import { CardDetectedRouter } from './card-detected.router';
import { CardOperationsService } from './card-operations.service';
import { CardWriterPolicyService } from './card-writer-policy.service';
import { ConversionTransferService } from '../secure-conversion/conversion-transfer.service';
import { SecuredReaderUpdates } from '../secure-conversion/secured-reader-updates';
import { AttractapCardHandler } from './handlers/card/card.handler';
import { AttractapCrashReportHandler } from './handlers/crash-report/crash-report.handler';
import { AttractapFirmwareHandler } from './handlers/firmware/firmware.handler';
import { LegacyFirmwareUpdateService } from './legacy-firmware-update.service';
import { AttractapFormsHandler } from './handlers/forms/forms.handler';
import { ReaderFormImages } from './handlers/forms/reader-form-images.service';
import { FormImageHandoffService } from '../../resources/forms/images/form-image-handoff.service';
import { AttractapProjectsHandler } from './handlers/projects/projects.handler';
import { ResourceActionGuard } from './handlers/resource-action.guard';
import { ResourceListService } from './handlers/resource-list/resource-list.service';
import { AttractapSessionHandler } from './handlers/session/session.handler';
import { AttractapProjectSwitchHandler } from './handlers/session/project-switch.handler';
import { AttractapMaintenanceHandler } from './handlers/maintenance/maintenance.handler';
import { AttractapMaintenanceRequestHandler } from './handlers/maintenance/maintenance-request.handler';
import { AttractapIntroductionGrantHandler } from './handlers/introductions/introduction-grant.handler';
import { AttractapIntroductionHandlers } from './handlers/introductions/introduction.handlers';
import { ReaderIntroductionsService } from './handlers/introductions/reader-introductions.service';
import { SessionEndMaintenanceRequests } from '../../resources/usage/sessions/session-end-maintenance-requests';
import { MaintenanceRequestService } from '../../resources/maintenances/maintenance-request.service';
import { ResourceListVisibilityService } from '../../resources/visibility/resource-list-visibility.service';
import { PairingService } from '../security/pairing.service';
import { ReaderSessionService } from '../security/reader-session.service';
import { AttractapSupervisionHandler } from './handlers/supervision/supervision.handler';
import { AttractapMassIntroductionHandler } from './handlers/mass-introduction/mass-introduction.handler';
import { AttractapUiHandler } from './handlers/ui/ui.handler';
import { ReaderBleDriver } from './handlers/ble/reader-ble.driver';
import { CardSessionService } from './handlers/ui/card-session.service';
import { IdentityCheckService } from '../identity-check/identity-check.service';
import { UiAuditService } from './handlers/ui/ui-audit.service';
import { UiScreenService } from './handlers/ui/ui-screen.service';
import { UiSlotService } from './handlers/ui/ui-slot.service';
import { ReaderActiveUsageService } from './reader-active-usage.service';
import { UiStepService } from './handlers/ui/ui-step.service';
import { ReaderStartGate } from './handlers/session/reader-start-gate.service';
import { PreStartService } from '../../resources/usage/pre-start/pre-start.service';
import { SessionEndNotifier } from '../../resources/usage/pre-start/session-end-notifier.service';
import { ReaderUiAlertsService } from '../../plugin-system/reader-ui/reader-ui-alerts.service';
import { ReaderUiSettingsService } from '../../plugin-system/reader-ui/reader-ui-settings.service';
import { ReaderUiRegistry } from '../../plugin-system/reader-ui/reader-ui.registry';
import { MassIntroductionService } from '../../resources/mass-introductions/mass-introduction.service';
import { AttractapGateway } from './websocket.gateway';
import { WebsocketService } from './websocket.service';
import { SESSION_SUBPROTOCOL } from '../security/session-framing';
import { AuthenticatedWebSocket } from './websocket.types';

const mockMetricsService = {
  attractapDevicesConnected: { inc: jest.fn(), dec: jest.fn(), set: jest.fn() },
  attractapReaderConnected: { set: jest.fn() },
  attractapNfcTapsTotal: { inc: jest.fn() },
  attractapFirmwareUpdatesTotal: { inc: jest.fn() },
};

const mockWsMetrics = {
  messageDuration: { observe: jest.fn() },
  messagesTotal: { inc: jest.fn() },
  connectionDuration: { observe: jest.fn() },
};

const mockMetricsToggle = { isEnabledCached: jest.fn().mockReturnValue(true) };

function createMockSocket(overrides: Partial<AuthenticatedWebSocket> = {}): AuthenticatedWebSocket {
  return {
    id: 'test-id',
    protocol: SESSION_SUBPROTOCOL,
    readerId: null,
    messageCount: 0,
    sendMessage: jest.fn().mockResolvedValue(undefined),
    sendBinaryData: jest.fn(),
    send: jest.fn(),
    close: jest.fn(),
    terminate: jest.fn(),
    state: {
      verifiedUserId: null,
      enrollment: null,
      enrollNewCardData: null,
      resetNfcCardData: null,
      ota: null,
    },
    ...overrides,
  } as unknown as AuthenticatedWebSocket;
}
export function gatewayProviders(
  attractapService: unknown,
  licenseService: unknown,
  security: Provider[] = [
    {
      provide: PairingService,
      useValue: {
        handleConnection: jest.fn(),
      },
    },
    {
      provide: ReaderSessionService,
      // A TLS session that signs in right away: the socket is registered like a paired reader's.
      useValue: {
        open: jest.fn(() => ({ close: jest.fn() })),
        accept: jest.fn(async (socket: unknown, _connection: unknown, onReady: (s: unknown) => void) =>
          onReady(socket),
        ),
      },
    },
  ],
): Provider[] {
  return [
    AttractapGateway,
    { provide: ReaderTimeZoneService, useValue: readerTimeZoneStub() },
    WebsocketService,
    { provide: AttractapService, useValue: attractapService },
    { provide: UsersService, useValue: {} },
    { provide: AttractapFirmwareService, useValue: {} },
    { provide: SumUpService, useValue: {} },
    { provide: BillingService, useValue: { getResourceUsageCharge: jest.fn().mockResolvedValue(null) } },
    { provide: LicenseService, useValue: licenseService },
    { provide: ResourceUsageService, useValue: {} },
    { provide: ResourceMaintenanceService, useValue: { hasActiveMaintenance: jest.fn().mockResolvedValue(false) } },
    { provide: ResourceHealthService, useValue: { listForResource: jest.fn().mockResolvedValue([]) } },
    { provide: ResourceIntroductionsService, useValue: {} },
    { provide: ResourceIntroducersService, useValue: {} },
    { provide: ResourceFlowsService, useValue: {} },
    { provide: ResourceFlowsExecutorService, useValue: {} },
    { provide: ProjectsService, useValue: {} },
    { provide: ResourceFormsService, useValue: {} },
    { provide: MetricsService, useValue: mockMetricsService },
    { provide: WS_METRICS, useValue: mockWsMetrics },
    { provide: MetricsToggleService, useValue: mockMetricsToggle },
    { provide: SupervisionService, useValue: {} },
    { provide: MassIntroductionService, useValue: { setReaderPort: jest.fn() } },
    { provide: RbacService, useValue: {} },
    { provide: AUDIT_RECORDER, useValue: { record: jest.fn().mockResolvedValue(undefined) } },
    CardConversationService,
    CardDetectedRouter,
    { provide: CardOperationsService, useValue: { verifyCard: jest.fn(), enroll: jest.fn(), reset: jest.fn() } },
    { provide: CardWriterPolicyService, useValue: { assertAllowed: jest.fn() } },
    { provide: SettingsService, useValue: { getDefaultLanguage: jest.fn().mockResolvedValue('de') } },
    { provide: ATTRACTAP_RESOURCE_READS, useValue: { findResource: jest.fn() } },
    ResourceListService,
    ResourceActionGuard,
    AttractapAuthHandler,
    AttractapFirmwareHandler,
    LegacyFirmwareUpdateService,
    {
      provide: ConversionTransferService,
      useValue: { chunk: jest.fn().mockResolvedValue(null), stagingInUse: jest.fn().mockResolvedValue(false) },
    },
    { provide: SecuredReaderUpdates, useValue: { prepare: jest.fn().mockResolvedValue(null) } },
    AttractapCrashReportHandler,
    AttractapCardHandler,
    AttractapFormsHandler,
    ReaderFormImages,
    {
      provide: FormImageHandoffService,
      useValue: {
        endForReader: jest.fn().mockResolvedValue(undefined),
        endHandoffs: jest.fn().mockResolvedValue(undefined),
      },
    },
    AttractapSessionHandler,
    AttractapProjectSwitchHandler,
    { provide: SessionEndMaintenanceRequests, useValue: { fileAfterEnd: jest.fn() } },
    AttractapMaintenanceRequestHandler,
    { provide: AttractapMaintenanceHandler, useValue: {} },
    { provide: AttractapIntroductionHandlers, useValue: {} },
    { provide: AttractapIntroductionGrantHandler, useValue: {} },
    { provide: ReaderIntroductionsService, useValue: {} },
    { provide: MaintenanceRequestService, useValue: { createRequest: jest.fn() } },
    {
      provide: ResourceListVisibilityService,
      useValue: { canSee: jest.fn().mockResolvedValue(true), filterVisible: jest.fn(async (_viewer, ids) => ids) },
    },
    { provide: ResourceMeteringService, useValue: { getLive: jest.fn() } },
    { provide: MeterPrices, useValue: { list: jest.fn().mockResolvedValue([]) } },
    { provide: ResourceOperatingAttributionService, useValue: { getForResource: jest.fn() } },
    AttractapBillingHandler,
    ReaderCostService,
    ReaderPricesService,
    ReaderTopUpsService,
    AttractapProjectsHandler,
    AttractapSupervisionHandler,
    AttractapMassIntroductionHandler,
    { provide: PreStartService, useValue: { hasHooks: () => false, evaluate: jest.fn() } },
    { provide: SessionEndNotifier, useValue: { ask: jest.fn().mockResolvedValue(null) } },
    { provide: ReaderUiRegistry, useValue: { providers: () => [] } },
    { provide: ReaderUiSettingsService, useValue: { widgetsEnabled: jest.fn().mockResolvedValue(true) } },
    {
      provide: ReaderUiAlertsService,
      useValue: { isReaderSuspended: () => false, onCleared: jest.fn(), touchCrash: jest.fn(), raise: jest.fn() },
    },
    CardSessionService,
    {
      provide: IdentityCheckService,
      useValue: { recordVerifiedTap: jest.fn(), hasArmed: jest.fn().mockResolvedValue(false) },
    },
    UiAuditService,
    UiStepService,
    UiSlotService,
    UiScreenService,
    { provide: ReaderActiveUsageService, useValue: { activeResourceIds: jest.fn(async () => new Set<number>()) } },
    AttractapUiHandler,
    ReaderStartGate,
    ReaderBleDriver,
    ...security,
  ];
}

export function registerAttractapGatewayFixture() {
  let gateway: AttractapGateway;

  let websocketService: WebsocketService;

  let licenseService: { verifyLicense: jest.Mock };
  let pairingService: { handleConnection: jest.Mock };
  let attractapService: { updateLastReaderConnection: jest.Mock; findReaderById: jest.Mock };

  beforeEach(async () => {
    licenseService = {
      verifyLicense: jest.fn().mockResolvedValue(undefined),
    };

    attractapService = {
      updateLastReaderConnection: jest.fn().mockResolvedValue(undefined),
      findReaderById: jest.fn().mockResolvedValue(null),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: gatewayProviders(attractapService, licenseService),
    }).compile();

    gateway = module.get(AttractapGateway);
    websocketService = module.get(WebsocketService);
    pairingService = module.get(PairingService);
  });
  return {
    get mockWsMetrics() {
      return mockWsMetrics;
    },
    get createMockSocket() {
      return createMockSocket;
    },
    get gateway() {
      return gateway;
    },
    get websocketService() {
      return websocketService;
    },
    get licenseService() {
      return licenseService;
    },
    get pairingService() {
      return pairingService;
    },
    get attractapService() {
      return attractapService;
    },
  };
}
