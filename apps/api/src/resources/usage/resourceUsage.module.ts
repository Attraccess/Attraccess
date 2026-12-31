import { NetworkRestrictionModule } from '../../network-restriction/network-restriction.module';
import { Module } from '@nestjs/common';
import { ResourceUsageController } from './sessions/resource-usage.controller';
import { ResourceUsageService } from './sessions/resource-usage.service';
import { ResourceActivityVisibilityService } from './authorization/resource-activity-visibility.service';
import { SettingsModule } from '../../settings/settings.module';
import { HealthPersistenceModule } from '../../database/adapters/resources/health-persistence.module';
import { RbacModule } from '../../users-and-auth/rbac/rbac.module';
import { ResourceUsageNoteNotificationListener } from './notifications/notes.listener';
import { ResourceSessionNotificationListener } from './notifications/session.listener';
import { SupervisedUsageAutoPromotionListener } from './sessions/supervised-usage-auto-promotion.listener';
import { NotificationsModule } from '../../notifications/notifications.module';
import { ResourceIntroducersModule } from '../introducers/resourceIntroducers.module';
import { ResourceIntroductionsModule } from '../introductions/resourceIntroductions.module';
import { ResourceGroupsModule } from '../groups/resourceGroups.module';
import { ResourceMaintenanceModule } from '../maintenances/maintenance.module';
import { BillingModule } from '../../billing/billing.module';
import { ResourceFlowsModule } from '../flows/resource-flows.module';
import { ProjectsModule } from '../../projects/projects.module';
import { ResourceFormsModule } from '../forms/forms.module';
import { ResourceHealthModule } from '../health/resource-health.module';
import { ResourceRetrainingModule } from '../retraining/resourceRetraining.module';
import { ResourceRetrainingController } from '../retraining/resourceRetraining.controller';
import { ResourceOperatingIntervalModule } from '../operating-intervals/resource-operating-interval.module';
import { ResourceTransactionsModule } from '../../database/resource-transactions.module';
import { DevicesPersistenceModule } from '../../database/adapters/devices/devices-persistence.module';
import { UsagePersistenceModule } from '../../database/adapters/usage/usage-persistence.module';
import { FlowPersistenceModule } from '../../database/adapters/flows/flow-persistence.module';
import { CompanionPersistenceModule } from '../../database/adapters/companion/companion-persistence.module';
import { FailedSessionEndRuleController } from './sessions/failed-session-end-rule.controller';
import { ResourceMeteringModule } from '../metering/resource-metering.module';
import { ReaderUiModule } from '../../plugin-system/reader-ui/reader-ui.module';
import { PreStartService } from './pre-start/pre-start.service';
import { SessionEndNotifier } from './pre-start/session-end-notifier.service';
import { WebStartStepStore } from './pre-start/web-start-step.store';
import { RESOURCE_USAGE_COLLABORATORS } from './resource-usage.collaborators';
import { ResourceUsageFlowsBridge } from './sessions/resource-usage-flows.bridge';
import { ResourceListVisibilityModule } from '../visibility/resource-list-visibility.module';
import { SessionAutoEndService } from './session-duration/session-auto-end.service';
import { SessionEndMaintenanceRequests } from './sessions/session-end-maintenance-requests';
import { LicenseModule } from '../../license/license.module';
import { ResourcesPersistenceModule } from '../../database/adapters/resources/resources-persistence.module';
import { RecentlyUsedResourcesService } from './recently-used/recently-used-resources.service';

@Module({
  imports: [
    ResourceListVisibilityModule,
    ResourcesPersistenceModule,
    ResourceTransactionsModule,
    UsagePersistenceModule,
    FlowPersistenceModule,
    CompanionPersistenceModule,
    DevicesPersistenceModule,
    HealthPersistenceModule,
    RbacModule,
    SettingsModule,
    NetworkRestrictionModule,
    NotificationsModule,
    ResourceIntroducersModule,
    ResourceIntroductionsModule,
    ResourceGroupsModule,
    ResourceRetrainingModule,
    ResourceMaintenanceModule,
    LicenseModule,
    BillingModule,
    ResourceFlowsModule,
    ResourceMeteringModule,
    ProjectsModule,
    ResourceFormsModule,
    ResourceHealthModule,
    ResourceOperatingIntervalModule,
    ReaderUiModule,
  ],
  controllers: [ResourceUsageController, FailedSessionEndRuleController, ResourceRetrainingController],
  providers: [
    ResourceUsageService,
    ...RESOURCE_USAGE_COLLABORATORS,
    ResourceUsageNoteNotificationListener,
    ResourceSessionNotificationListener,
    SupervisedUsageAutoPromotionListener,
    ResourceActivityVisibilityService,
    PreStartService,
    WebStartStepStore,
    SessionEndNotifier,
    ResourceUsageFlowsBridge,
    SessionAutoEndService,
    SessionEndMaintenanceRequests,
    RecentlyUsedResourcesService,
  ],
  exports: [
    ResourceUsageService,
    ResourceActivityVisibilityService,
    PreStartService,
    SessionEndNotifier,
    SessionEndMaintenanceRequests,
    RecentlyUsedResourcesService,
  ],
})
export class ResourceUsageModule {}
