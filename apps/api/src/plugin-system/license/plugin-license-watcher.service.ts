import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { OnEvent } from '@nestjs/event-emitter';
import { LICENSE_KEY_NOT_CONFIGURED, LicenseService } from '../../license/license.service';
import { LICENSE_KEY_CHANGED_EVENT } from '../../settings/constants';
import { arePluginsDisabled } from '../plugins-disabled';
import { PluginService } from '../plugin.service';
import type { PluginLicenseSnapshot } from './plugin-license';

/**
 * Plugin load decisions are made once at startup. After the stored license keys or the module switches changed, this restarts the API exactly when
 * that would change the decision of at least one license-gated plugin. The change event also comes from the license
 * server sync (managed keys), from `LicenseExpiryService`, which fires it when a stored key expires while the API runs,
 * and from `LicenseKeyChangeRelay` when another API node stored keys.
 */
@Injectable()
export class PluginLicenseWatcher {
  private readonly logger = new Logger(PluginLicenseWatcher.name);

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly pluginService: PluginService,
  ) {}

  @OnEvent(LICENSE_KEY_CHANGED_EVENT)
  async onLicenseKeyChanged(): Promise<void> {
    if (arePluginsDisabled()) return;

    let snapshot: PluginLicenseSnapshot;
    try {
      const data = await this.moduleRef.get(LicenseService, { strict: false }).getLicenseData();
      snapshot = {
        valid: data.valid,
        modules: data.valid ? data.modules : [],
        disabledModules: data.disabledModules,
      };
      // AppModule.onModuleInit aborts startup when keys are stored and none of them verifies. Restarting into that
      // would take the API down, so keep running and let the admin correct the keys; the next startup applies them.
      // Removing every key is different: startup skips the check, so a restart is safe and unloads the plugins that
      // need a license.
      if (!data.valid && data.reason !== LICENSE_KEY_NOT_CONFIGURED) {
        this.logger.warn(`No stored license key is valid (${data.reason ?? 'unknown reason'}); not restarting.`);
        return;
      }
    } catch (error) {
      this.logger.warn(`Could not verify the license keys (${String(error)}); not restarting.`);
      return;
    }

    if (PluginService.licenseDecisionChanges(snapshot)) {
      this.logger.log('The license change affects which plugins load; restarting.');
      this.pluginService.requestRestart();
    }
  }
}
