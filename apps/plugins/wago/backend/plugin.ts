import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { DynamicModule } from '@nestjs/common';
import { WagoControllerApi } from './controllers/controller';
import { WagoManagementController } from './controllers/management.controller';
import { WagoRemovalService } from './controllers/removal.service';
import { WagoAccessService } from './access/access';
import { WagoChangeService } from './changes/service';
import { WagoService } from './controllers/service';
import { WagoSetupController } from './setup/controller';
import { EMAIL_TEMPLATES, NOTIFICATION_CATEGORIES } from './setup/notify';
import { WagoSetupService } from './setup/service';
import { WagoRuntimeArtifactsService } from './runtime/artifacts/service';
import { WagoArtifactsController } from './runtime/artifacts/controller';
import { WagoDiagnosticsController, WagoDiagnosticsService } from './devices/live/diagnostics.service';
import { WagoControllersDirectory } from './devices/controllers-directory';
import { WagoDeviceProvider } from './devices/device-provider.service';
import { WagoLiveState } from './devices/live/live-state.service';
import { WAGO_AUDIT_DOMAIN } from './audit/policy';
import { WagoLiveUpdatesService } from './wago-live-updates.service';
import { wagoStorage } from './storage';
import { WagoScadaPublisher } from './scada/publisher';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
class WagoPluginModule {}

const plugin: PluginBackendModule = {
  storage: wagoStorage,
  auditDomains: [WAGO_AUDIT_DOMAIN],
  notificationCategories: NOTIFICATION_CATEGORIES,
  emailTemplates: EMAIL_TEMPLATES,
  register(context: PluginContext): DynamicModule {
    return {
      module: WagoPluginModule,
      controllers: [
        WagoControllerApi,
        WagoArtifactsController,
        WagoDiagnosticsController,
        WagoManagementController,
        WagoSetupController,
      ],
      providers: [
        { provide: PLUGIN_CONTEXT, useValue: context },
        WagoService,
        WagoAccessService,
        WagoChangeService,
        WagoRemovalService,
        WagoLiveState,
        WagoRuntimeArtifactsService,
        WagoDiagnosticsService,
        WagoControllersDirectory,
        WagoDeviceProvider,
        WagoSetupService,
        WagoLiveUpdatesService,
        WagoScadaPublisher,
      ],
    };
  },
};
export default plugin;
