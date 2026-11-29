import { Inject, Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';

import { AuditQueryService } from '../audit/audit-query.service';
import { readAuditSettings } from '../audit/audit.config';
import { AuditQueryDto } from '../audit/dto/audit-query.dto';
import { auditPluginIdentity, auditSubjectKeyId } from '../audit/policies/administration';
import { AUDIT_RECORDER, AuditRecorder, SYSTEM_AUDIT_ACTOR } from '../audit/recorder/audit-event';
import { SettingsStoreService } from '../settings/settings-store.service';

import { PluginService } from './plugin.service';
import { PluginBootGuard } from './runtime/boot-guard';

/**
 * Records `plugin.startup_failed` for the plugins a startup disabled. The failed process cannot do it (it may not
 * even have a database), so the quarantine keeps a marker until a later startup has written the entry.
 */
@Injectable()
export class PluginStartupFailureAuditService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PluginStartupFailureAuditService.name);

  constructor(
    private readonly settings: SettingsStoreService,
    @Optional() @Inject(AUDIT_RECORDER) private readonly audit?: AuditRecorder,
    @Optional() private readonly auditQuery?: AuditQueryService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.audit || !this.auditQuery) return;
    for (const { pluginDirectory, phase, pendingAudit } of PluginBootGuard.pendingFailureAudits()) {
      const { operationId, restartRequested } = pendingAudit;
      try {
        const manifest = PluginService.getDiscoveredPlugins().find(
          (plugin) => plugin.pluginDirectory === pluginDirectory,
        );
        // A package that is no longer there cannot be named; its marker waits until it is back or cleared.
        if (!manifest) continue;
        const config = await readAuditSettings(this.settings);
        if (config.enabled && config.domains.includes('administration')) {
          // The entry may exist already when the marker could not be cleared after writing it.
          const existing = await this.auditQuery.list(
            Object.assign(new AuditQueryDto(), { action: 'plugin.startup_failed', operationId, limit: 1 }),
          );
          if (!existing.items.length) {
            const receipt = await this.audit.record({
              domain: 'administration',
              action: 'plugin.startup_failed',
              operationId,
              actor: SYSTEM_AUDIT_ACTOR,
              subject: { type: 'plugin-package', id: auditSubjectKeyId(manifest.name) },
              outcome: 'failed',
              details: {
                ...auditPluginIdentity(manifest),
                pluginId: manifest.id,
                // Unknown when only the stack trace named the plugin, for example for a throwing constructor.
                ...(phase ? { failurePhase: phase } : {}),
                restartRequested: restartRequested ? 1 : 0,
              },
            });
            if (receipt.status !== 'recorded') continue;
          }
        }
        PluginBootGuard.completeFailureAudit(PluginService.PLUGIN_PATH, pluginDirectory, operationId);
      } catch (error) {
        // The marker stays for a later startup.
        const plugin = PluginBootGuard.pluginLabel(PluginService.PLUGIN_PATH, pluginDirectory);
        this.logger.warn(`Could not audit the startup failure of ${plugin}: ${(error as Error).message}`);
      }
    }
  }
}
