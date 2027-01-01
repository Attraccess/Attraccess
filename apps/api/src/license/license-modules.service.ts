import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { auditSubjectKeyId } from '../audit/policies/administration';
import { AUDIT_RECORDER, AuditActor, AuditRecorder } from '../audit/recorder/audit-event';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import { PluginService } from '../plugin-system/plugin.service';
import { SettingsService } from '../settings/settings.service';
import type { LicenseDataDto } from './dtos/license.dto';
import { LicenseModuleDto } from './dtos/license-module.dto';
import { LicenseService } from './license.service';

const SETTING_KEY = 'app.disabledLicenseModules';

/** The recorded state of a switch, as the audit log's before/after snapshot. */
const switchSnapshot = (enabled: boolean) => JSON.stringify({ moduleSwitch: enabled ? 'on' : 'off' });

/** Whether switching `module` changes which plugins load; the same question `PluginLicenseWatcher` asks afterwards. */
function restartsServer({ valid, modules, disabledModules = [] }: LicenseDataDto, module: string): boolean {
  const without = (list: string[]) => list.filter((other) => other !== module);
  return PluginService.licenseDecisionChanges(
    modules.includes(module)
      ? { valid, modules: without(modules), disabledModules: [...disabledModules, module] }
      : { valid, modules: [...modules, module], disabledModules: without(disabledModules) },
  );
}

/** The module switches: which of the modules the license grants are in use. */
@Injectable()
export class LicenseModulesService {
  constructor(
    private readonly licenseService: LicenseService,
    private readonly settingsService: SettingsService,
    private readonly eventEmitter: EventEmitter2,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** One entry per module the license grants. */
  async list(): Promise<LicenseModuleDto[]> {
    const license = await this.licenseService.getLicenseData();
    const entry = (enabled: boolean) => (module: string) => ({
      module,
      enabled,
      restartsServer: restartsServer(license, module),
    });
    return [...license.modules.map(entry(true)), ...(license.disabledModules ?? []).map(entry(false))].sort((a, b) =>
      a.module.localeCompare(b.module),
    );
  }

  async setEnabled(module: string, enabled: boolean, actor: AuditActor): Promise<LicenseModuleDto[]> {
    const granted = await this.licenseService.getGrantedLicenseData();
    if (!granted.modules.includes(module)) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'LICENSE_MODULE_NOT_GRANTED',
        message: 'The license does not grant this module',
      });
    }
    const wasEnabled = await this.settingsService.setLicenseModuleEnabled(module, enabled);
    if (wasEnabled !== enabled) {
      try {
        await this.audit.record({
          domain: 'administration',
          action: 'settings.license_module.changed',
          actor,
          subject: { type: 'setting', id: auditSubjectKeyId(SETTING_KEY) },
          details: {
            settingKey: SETTING_KEY,
            licenseModule: module,
            before: switchSnapshot(wasEnabled),
            after: switchSnapshot(enabled),
          },
        });
      } finally {
        // The same event as for changed keys: every node drops its caches, closes what the module had open and
        // restarts when a plugin has to load or unload. Last: the event may restart the server.
        this.eventEmitter.emit(LICENSE_KEY_CHANGED_EVENT);
      }
    }
    return this.list();
  }
}
