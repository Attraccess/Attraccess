import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { DynamicModule } from '@nestjs/common';
import { WagoControllerApi } from './controllers/controller';
import { WagoService } from './controllers/service';
import { WagoDeviceLock } from './controllers/device-lock';
import { WagoSetupController } from './setup/controller';
import { EMAIL_TEMPLATES, NOTIFICATION_CATEGORIES } from './setup/notify';
import { WagoSetupService } from './setup/service';
import { WagoCredentialRotationService } from './credentials/service';
import { WagoRuntimeArtifactsService } from './runtime/artifacts/service';
import { WagoArtifactsController } from './runtime/artifacts/controller';
import { WagoDiagnosticsController } from './diagnostics/service';
import { WagoDiagnosticsService } from './diagnostics/service';
import { WagoCommissioningReadiness } from './runtime/readiness/readiness';
import { WagoControllersDirectory } from './devices/controllers-directory';
import { WagoDeviceProvider } from './devices/device-provider.service';
import { WagoLiveState } from './devices/live/live-state.service';
import { WAGO_AUDIT_DOMAIN } from './audit/policy';
import { WagoManagedRuntimeService } from './runtime/managed/service';
import { WagoUpdatesController } from './runtime/update/controller';
import { WagoNetworkChangeService } from './network/service';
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
        WagoUpdatesController,
        WagoSetupController,
      ],
      providers: [
        { provide: PLUGIN_CONTEXT, useValue: context },
        WagoService,
        WagoDeviceLock,
        WagoLiveState,
        WagoRuntimeArtifactsService,
        WagoCommissioningReadiness,
        WagoDiagnosticsService,
        WagoControllersDirectory,
        WagoDeviceProvider,
        WagoManagedRuntimeService,
        WagoSetupService,
        WagoCredentialRotationService,
        WagoNetworkChangeService,
        WagoLiveUpdatesService,
        WagoScadaPublisher,
      ],
    };
  },
};
export default plugin;
