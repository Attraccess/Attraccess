import { Module } from '@nestjs/common';
import { AuthPersistenceModule } from '../database/adapters/auth/auth-persistence.module';
import { AttractapPersistenceModule } from '../database/adapters/attractap/attractap-persistence.module';
import { AttractapController } from './attractap.controller';
import { ResourceAttractapsController } from './resource-attractaps.controller';
import { AttractapService } from './attractap.service';
import { WebsocketService } from './websockets/websocket.service';
import { ReaderRouter } from './websockets/reader-router';
import { ReaderScreenService } from './websockets/reader-screen.service';
import { ReaderEventRelay } from './websockets/reader-event-relay';
import { ReaderCredentialRecheck } from './websockets/reader-credential-recheck';
import { ReaderLicenseDisconnect } from './websockets/reader-license-disconnect';
import { ClusterPairingService } from './security/cluster-pairing.service';
import { AttractapGateway } from './websockets/websocket.gateway';
import { AttractapNfcCardsController } from './card.controller';
import { CardAccessService } from './card-access.service';
import { WebSocketEventService } from './websockets/websocket-event.service';
import { ResourceListService } from './websockets/handlers/resource-list/resource-list.service';
import { ResourceActionGuard } from './websockets/handlers/resource-action.guard';
import { ReaderTimeZoneService } from './websockets/reader-time-zone.service';
import { AttractapAuthHandler } from './websockets/handlers/auth/auth.handler';
import { AttractapFirmwareHandler } from './websockets/handlers/firmware/firmware.handler';
import { LegacyFirmwareUpdateService } from './websockets/legacy-firmware-update.service';
import { AttractapCrashReportHandler } from './websockets/handlers/crash-report/crash-report.handler';
import { IdentityCheckService } from './identity-check/identity-check.service';
import { ConnectionHelpController } from './connection-help/connection-help.controller';
import { ReaderSiteTestService } from './connection-help/site-test.service';
import { IdentityCheckController } from './identity-check/identity-check.controller';
import { AttractapCardHandler } from './websockets/handlers/card/card.handler';
import { AttractapFormsHandler } from './websockets/handlers/forms/forms.handler';
import { ReaderFormImages } from './websockets/handlers/forms/reader-form-images.service';
import { AttractapSessionHandler } from './websockets/handlers/session/session.handler';
import { AttractapProjectSwitchHandler } from './websockets/handlers/session/project-switch.handler';
import { AttractapMaintenanceHandler } from './websockets/handlers/maintenance/maintenance.handler';
import { AttractapDocumentationHandler } from './websockets/handlers/documentation/documentation.handler';
import { AttractapResourceImageHandler } from './websockets/handlers/resource-images/resource-image.handler';
import { FocusDetector } from './reader-images/focus-detector';
import { ResourceReaderImagesService } from './reader-images/resource-reader-images.service';
import { DocumentationImagesService } from './websockets/handlers/documentation/documentation-images.service';
import { AttractapIntroductionGrantHandler } from './websockets/handlers/introductions/introduction-grant.handler';
import { AttractapMachineHelpHandler } from './websockets/handlers/session/machine-help.handler';
import { AttractapIntroductionRequestHandler } from './websockets/handlers/introductions/introduction-request.handler';
import { AttractapMassIntroductionStartHandler } from './websockets/handlers/introductions/mass-introduction-start.handler';
import { AttractapIntroductionHandlers } from './websockets/handlers/introductions/introduction.handlers';
import { ReaderIntroductionsService } from './websockets/handlers/introductions/reader-introductions.service';
import { AttractapMaintenanceRequestHandler } from './websockets/handlers/maintenance/maintenance-request.handler';
import { AttractapBillingHandler } from './websockets/handlers/billing/billing.handler';
import { ReaderCostService } from './websockets/handlers/billing/reader-cost.service';
import { ReaderPricesService } from './websockets/handlers/billing/reader-prices.service';
import { ReaderTopUpsService } from './websockets/handlers/billing/reader-top-ups.service';
import { AttractapProjectsHandler } from './websockets/handlers/projects/projects.handler';
import { AttractapSupervisionHandler } from './websockets/handlers/supervision/supervision.handler';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AttractapPairingController } from './pairing.controller';
import { CredentialRegistryService } from './security/credential-registry.service';
import { HandshakeLimiter } from './security/handshake-limiter';
import { InstallationIdentityService } from './security/installation-identity.service';
import { PairingService } from './security/pairing.service';
import { ReaderControlService } from './security/reader-control.service';
import { EfuseReportService } from './security/efuse-report.service';
import { ReaderSessionService } from './security/reader-session.service';
import { SessionMetrics } from './security/session-metrics';
import { SecureBootKeyService } from './secure-boot/secure-boot-key.service';
import { SECURE_BOOT_KEY_CHANGE_GUARD } from './secure-boot/secure-boot-key-change-guard.port';
import { SecureImageService } from './secure-boot/secure-image.service';
import { AttractapSecureBootKeysController } from './secure-boot/secure-boot-keys.controller';
import { ConversionAudit } from './secure-conversion/conversion-audit';
import { ConversionImages } from './secure-conversion/conversion-images';
import { ConversionKeyChangeGuard } from './secure-conversion/conversion-key-change-guard';
import { ConversionProtocolService } from './secure-conversion/conversion-protocol.service';
import { ConversionSessionRegistry } from './secure-conversion/conversion-session-registry';
import { ConversionTransferService } from './secure-conversion/conversion-transfer.service';
import { PreflightExpectations } from './secure-conversion/preflight-expectations';
import { SecureConversionController } from './secure-conversion/secure-conversion.controller';
import { SecureConversionService } from './secure-conversion/secure-conversion.service';
import { SecuredReaderUpdates } from './secure-conversion/secured-reader-updates';
import { UsersAndAuthModule } from '../users-and-auth/users-and-auth.module';
import { ResourcesModule } from '../resources/resources.module';
import { ResourceUsageModule } from '../resources/usage/resourceUsage.module';
import { AttractapFirmwareController } from './firmware.controller';
import { AttractapFirmwareService } from './firmware.service';
import { CoredumpSymbolicationService } from './coredump-symbolication.service';
import { ResourceMaintenanceModule } from '../resources/maintenances/maintenance.module';
import { ResourceHealthModule } from '../resources/health/resource-health.module';
import { LicenseModule } from '../license/license.module';
import { ResourceIntroductionsModule } from '../resources/introductions/resourceIntroductions.module';
import { ResourceIntroducersModule } from '../resources/introducers/resourceIntroducers.module';
import { ResourceGroupsModule } from '../resources/groups/resourceGroups.module';
import { ResourceFlowsModule } from '../resources/flows/resource-flows.module';
import { BillingModule } from '../billing/billing.module';
import { ProjectsModule } from '../projects/projects.module';
import { ResourceFormsModule } from '../resources/forms/forms.module';
import { SupervisionModule } from '../resources/supervision/supervision.module';
import { AttractapMassIntroductionHandler } from './websockets/handlers/mass-introduction/mass-introduction.handler';
import { MassIntroductionModule } from '../resources/mass-introductions/mass-introduction.module';
import { ResourceRetrainingModule } from '../resources/retraining/resourceRetraining.module';
import { IntroductionsPersistenceModule } from '../database/adapters/resources/introductions-persistence.module';
import { MessagingModule } from '../messaging/messaging.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ResourceMeteringModule } from '../resources/metering/resource-metering.module';
import { ResourceOperatingAttributionModule } from '../resources/operating-intervals/resource-operating-attribution.module';
import { DeviceEnrollmentModule } from '../device-enrollment/device-enrollment.module';
import { SettingsModule } from '../settings/settings.module';
import { CardConversationService } from './websockets/card-conversation.service';
import { CardDetectedRouter } from './websockets/card-detected.router';
import { CardOperationsService } from './websockets/card-operations.service';
import { CardWriterPolicyService } from './websockets/card-writer-policy.service';
import { CardWriterSettingsController } from './card-writer-settings.controller';
import { EncryptionModule } from '../encryption/encryption.module';
import { ReaderUiModule } from '../plugin-system/reader-ui/reader-ui.module';
import { AttractapUiHandler } from './websockets/handlers/ui/ui.handler';
import { CardSessionService } from './websockets/handlers/ui/card-session.service';
import { UiAuditService } from './websockets/handlers/ui/ui-audit.service';
import { UiScreenService } from './websockets/handlers/ui/ui-screen.service';
import { UiSlotService } from './websockets/handlers/ui/ui-slot.service';
import { ReaderActiveUsageService } from './websockets/reader-active-usage.service';
import { UiStepService } from './websockets/handlers/ui/ui-step.service';
import { ReaderStartGate } from './websockets/handlers/session/reader-start-gate.service';
import { ReaderUiAdminController } from './reader-ui-admin.controller';

import { ReaderBleDriver } from './websockets/handlers/ble/reader-ble.driver';
import { BLE_TRANSPORT_DRIVER } from '../plugin-system/ble/ble-transport-driver';
import { ResourceListVisibilityModule } from '../resources/visibility/resource-list-visibility.module';

@Module({
  imports: [
    ResourceListVisibilityModule,
    EventEmitterModule.forRoot(),
    AttractapPersistenceModule,
    AuthPersistenceModule,
    UsersAndAuthModule,
    ResourcesModule,
    ResourceUsageModule,
    ResourceMaintenanceModule,
    ResourceHealthModule,
    LicenseModule,
    ResourceIntroductionsModule,
    ResourceIntroducersModule,
    ResourceGroupsModule,
    ResourceFlowsModule,
    BillingModule,
    ProjectsModule,
    ResourceFormsModule,
    SupervisionModule,
    MassIntroductionModule,
    IntroductionsPersistenceModule,
    ResourceRetrainingModule,
    MessagingModule,
    NotificationsModule,
    DeviceEnrollmentModule,
    SettingsModule,
    EncryptionModule,
    ResourceMeteringModule,
    ResourceOperatingAttributionModule,
    ReaderUiModule,
  ],
  providers: [
    { provide: HandshakeLimiter, useFactory: () => new HandshakeLimiter() },
    InstallationIdentityService,
    CredentialRegistryService,
    PairingService,
    ClusterPairingService,
    ReaderControlService,
    EfuseReportService,
    ReaderSessionService,
    SecureBootKeyService,
    { provide: SECURE_BOOT_KEY_CHANGE_GUARD, useClass: ConversionKeyChangeGuard },
    SecureImageService,
    ConversionAudit,
    ConversionImages,
    ConversionProtocolService,
    ConversionSessionRegistry,
    ConversionTransferService,
    PreflightExpectations,
    SecureConversionService,
    SecuredReaderUpdates,
    SessionMetrics,
    CardAccessService,
    AttractapService,
    CardConversationService,
    CardDetectedRouter,
    CardOperationsService,
    CardWriterPolicyService,
    WebsocketService,
    ReaderRouter,
    ReaderScreenService,
    ReaderEventRelay,
    ReaderCredentialRecheck,
    ReaderLicenseDisconnect,
    AttractapGateway,
    WebSocketEventService,
    AttractapFirmwareService,
    CoredumpSymbolicationService,
    ResourceListService,
    ResourceActionGuard,
    AttractapAuthHandler,
    ReaderTimeZoneService,
    AttractapFirmwareHandler,
    LegacyFirmwareUpdateService,
    AttractapCrashReportHandler,
    AttractapCardHandler,
    AttractapFormsHandler,
    ReaderFormImages,
    AttractapSessionHandler,
    AttractapProjectSwitchHandler,
    AttractapMachineHelpHandler,
    AttractapMaintenanceRequestHandler,
    AttractapMaintenanceHandler,
    AttractapDocumentationHandler,
    DocumentationImagesService,
    AttractapResourceImageHandler,
    ResourceReaderImagesService,
    FocusDetector,
    ReaderIntroductionsService,
    AttractapIntroductionRequestHandler,
    AttractapIntroductionGrantHandler,
    AttractapMassIntroductionStartHandler,
    AttractapIntroductionHandlers,
    AttractapBillingHandler,
    ReaderCostService,
    ReaderPricesService,
    ReaderTopUpsService,
    AttractapProjectsHandler,
    AttractapSupervisionHandler,
    AttractapMassIntroductionHandler,
    CardSessionService,
    UiAuditService,
    UiStepService,
    UiSlotService,
    UiScreenService,
    ReaderActiveUsageService,
    AttractapUiHandler,
    ReaderStartGate,
    ReaderBleDriver,
    IdentityCheckService,
    ReaderSiteTestService,
    // Plugin BLE through readers: PluginBleService looks the transport up under this host-only token.
    { provide: BLE_TRANSPORT_DRIVER, useExisting: ReaderBleDriver },
  ],
  controllers: [
    AttractapController,
    AttractapNfcCardsController,
    CardWriterSettingsController,
    AttractapFirmwareController,
    ResourceAttractapsController,
    AttractapPairingController,
    AttractapSecureBootKeysController,
    SecureConversionController,
    ReaderUiAdminController,
    IdentityCheckController,
    ConnectionHelpController,
  ],
})
export class AttractapModule {}
