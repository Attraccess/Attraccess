import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';

import { serverTimeZone } from '../common/server-time-zone';
import { randomUUID } from 'crypto';

import {
  AdministrationAuditAction,
  auditPluginIdentity,
  auditSubjectKeyId,
  safeAuditOrigin,
  safeRequestedSpec,
} from '../audit/policies/administration';

import {
  AUDIT_RECORDER,
  AuditActor,
  AuditDetails,
  AuditRecorder,
  SYSTEM_AUDIT_ACTOR,
} from '../audit/recorder/audit-event';

import { FileUpload } from '../common/types/file-upload.types';

import { resolvePluginChannel } from '../config/app.config';

import { AddPluginRegistryDto } from './dto/npm-plugin-request.dto';

import { InstalledNpmPlugin, NpmPluginAuditState, NpmPluginService } from './npm-plugin.service';

import { automaticUpdateRefusal } from './npm/package-models';

import { packageNamesOf } from './plugin-identity-migration';
import { PluginService } from './plugin.service';
import { duplicatePluginId } from './runtime/plugin-identity';
import { isPluginRestartRequired } from './runtime/restart-required';

import { PluginUninstallService } from './plugin-uninstall.service';

import { PluginDataService, type PluginDataSummary } from './plugin-data.service';

import type { LoadedPluginManifest } from './plugin.manifest';

/** What to do with the data of the plugins a removal takes. */
export interface PluginRemovalOptions {
  /** Delete the removed plugins' data permanently (off: it is kept, and a reinstall continues with it). */
  deleteData?: boolean;
  /** The plugin names typed to confirm deleting protected data. */
  confirmations?: string[];
}

/** The plugins whose data could not be deleted completely (the rest is listed under the data of removed plugins). */
export interface PluginRemovalResult {
  dataDeletionIncomplete: string[];
}

type PluginAuditAction = Extract<AdministrationAuditAction, `plugin.${string}`>;

type PackageOverride = NonNullable<InstalledNpmPlugin['updateOverride']>;

/**
 * Plugin package, registry and lifecycle changes made by an administrator, and their audit. Without an actor
 * (an internal caller) nothing is audited. Package changes only mark a restart as required
 * (`markPluginRestartRequired`); the administrator restarts with {@link restart}. A retry still restarts
 * at once, and the update scheduler restarts for its own updates inside the scheduled window.
 */
@Injectable()
export class PluginAdministrationService {
  constructor(
    private readonly pluginService: PluginService,
    private readonly pluginUninstall: PluginUninstallService,
    private readonly npmPluginService: NpmPluginService,
    private readonly pluginData: PluginDataService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async setUpdatePolicy(body: Record<string, unknown>, actor: AuditActor) {
    const policy = await this.npmPluginService.setUpdatePolicy(body);
    await this.record(actor, 'plugin.update_policy_updated', 1, 'plugin-policy', {
      checksEnabled: policy.checksEnabled ? 1 : 0,
      automaticUpdates: policy.automaticUpdates ? 1 : 0,
      updateMode: policy.mode,
      maintenanceWeekdays: policy.schedule.weekdays.join(','),
      maintenanceStartMinute: policy.schedule.startMinute,
      maintenanceDurationMinutes: policy.schedule.durationMinutes,
      // Not chosen by the admin: the server zone (`TZ`) the window runs in when the policy was saved.
      maintenanceTimeZone: serverTimeZone(),
      prerelease: policy.prerelease ? 1 : 0,
    });
    return policy;
  }

  async checkAllInstalled(actor: AuditActor) {
    const installed = await this.npmPluginService.checkAllInstalled();
    for (const plugin of installed) await this.recordPackage(actor, 'plugin.checked', plugin);
    return installed;
  }

  async checkInstalled(packageName: string, actor: AuditActor) {
    const installed = await this.npmPluginService.checkInstalled(packageName);
    await this.recordPackage(actor, 'plugin.checked', installed);
    return installed;
  }

  async updateRequestedSpec(packageName: string, requestedSpec: string, actor: AuditActor) {
    const installed = await this.npmPluginService.updateRequestedSpec(packageName, requestedSpec);
    await this.recordPackage(actor, 'plugin.spec_updated', installed);
    return installed;
  }

  async updateOverride(packageName: string, updateOverride: PackageOverride, actor: AuditActor) {
    const installed = await this.npmPluginService.updateOverride(packageName, updateOverride);
    await this.recordPackage(actor, 'plugin.update_override_updated', installed);
    return installed;
  }

  async updateVersionPolicy(
    packageName: string,
    requestedSpec: string,
    updateOverride: PackageOverride,
    actor: AuditActor,
  ) {
    const installed = await this.npmPluginService.updateVersionPolicy(packageName, requestedSpec, updateOverride);
    await this.recordPackage(actor, 'plugin.package_policy_updated', installed);
    return installed;
  }

  replaceInstalled(
    packageName: string,
    version: string,
    options: { approvedPermissionAdditions?: string[]; approvedMajorVersion?: boolean; planToken?: string },
    actor?: AuditActor,
  ) {
    const before = this.npmPluginService.listInstalled().find((plugin) => plugin.name === packageName);
    return this.installWithAudit(
      actor,
      'plugin.replaced',
      packageName,
      before?.requestedSpec ?? version,
      (state) =>
        this.npmPluginService.replaceInstalled(
          packageName,
          version,
          options.approvedPermissionAdditions ?? [],
          options.approvedMajorVersion === true,
          state,
          options.planToken,
        ),
      before,
    );
  }

  /**
   * An update the host installs on its own, audited as the system actor. It goes through the same replacement as a
   * manual one and approves nothing: no new permissions, no major version, no additional plugins. The restart is left
   * to the caller (`onRestartRequired`), so that one restart activates several updates.
   */
  applyAutomaticUpdate(packageName: string, version: string, onRestartRequired: () => void) {
    const before = this.npmPluginService.listInstalled().find((plugin) => plugin.name === packageName);
    return this.installWithAudit(
      SYSTEM_AUDIT_ACTOR,
      'plugin.replaced',
      packageName,
      before?.requestedSpec ?? version,
      async (state) => {
        await this.assertAutomaticUpdateSource(packageName, version, before);
        const plan = await this.npmPluginService.installPlan(packageName, version, before?.registryId);
        if (plan.plugins.some((plugin) => plugin.name !== packageName && plugin.action !== 'reuse'))
          throw new BadRequestException('The update needs other plugins installed or changed; install it manually');
        return this.npmPluginService.replaceInstalled(packageName, version, [], false, state, plan.token);
      },
      before,
      onRestartRequired,
    );
  }

  /** The check of the update offer, repeated right before an unattended install (see `automaticUpdateRefusal`). */
  private async assertAutomaticUpdateSource(packageName: string, version: string, before?: InstalledNpmPlugin) {
    if (!before) throw new NotFoundException('Plugin package is not installed');
    const versions = await this.npmPluginService.installedVersionCandidates(packageName);
    const candidate = versions.find((item) => item.version === version);
    if (!candidate) throw new NotFoundException('Package version not found');
    const refusal = automaticUpdateRefusal(candidate, before, versions);
    if (refusal) throw new BadRequestException(`${refusal}; install it manually`);
  }

  /** `recordAs` is the requested spec to remember when it differs from the `spec` that is installed. */
  install(
    packageName: string,
    spec: string | undefined,
    registryId?: string,
    planToken?: string,
    actor?: AuditActor,
    recordAs?: string,
  ) {
    const requestedSpec = recordAs ?? spec ?? resolvePluginChannel();
    return this.installWithAudit(actor, 'plugin.installed', packageName, requestedSpec, (state) =>
      this.npmPluginService.install(packageName, spec, registryId, state, planToken, recordAs),
    );
  }

  /** The packages a removal takes with it, each with the data its plugin keeps (and whether it is protected). */
  async removalPlan(packageName: string): Promise<Array<InstalledNpmPlugin & { data: PluginDataSummary | null }>> {
    const removing = this.npmPluginService.removalPlan(packageName);
    const manifests = this.manifestsOf(removing);
    // One read of the data records and row counts for the whole closure.
    const summaries = await this.pluginData.summariesOf(manifests);
    return removing.map((installed) => {
      const index = manifests.findIndex((manifest) => manifest.pluginDirectory === installed.installPath);
      return { ...installed, data: index === -1 ? null : summaries[index] };
    });
  }

  /**
   * Removes the package and the dependants the administrator approved, auditing each removed package. With
   * `deleteData`, every removed plugin's data is deleted too; a protected plugin needs its name in `confirmations`.
   */
  async removePackageGraph(
    packageName: string,
    approvedDependants: string[],
    actor?: AuditActor,
    options: PluginRemovalOptions = {},
  ): Promise<PluginRemovalResult> {
    const removing = this.npmPluginService.removalPlan(packageName);
    return this.removePackages(removing, options, actor, () =>
      this.npmPluginService.removeInstalled(packageName, approvedDependants),
    );
  }

  async removeInstalled(
    packageName: string,
    actor?: AuditActor,
    options: PluginRemovalOptions = {},
  ): Promise<PluginRemovalResult> {
    const installed = this.npmPluginService.listInstalled().find((plugin) => plugin.name === packageName);
    return this.removePackages(installed ? [installed] : [], options, actor, () =>
      this.npmPluginService.removeInstalled(packageName),
    );
  }

  /**
   * The npm removal: the files go in one file transaction, the running code is stopped, its health entries are
   * cleared, and only then (from the host's data record, without the bundle) the data is deleted when asked for.
   */
  private async removePackages(
    removing: InstalledNpmPlugin[],
    options: PluginRemovalOptions,
    actor: AuditActor | undefined,
    removeFiles: () => Promise<void>,
  ): Promise<PluginRemovalResult> {
    // Read before the removal moves the directories, so discovery still finds them.
    const manifests = this.manifestsOf(removing);
    // A plugin whose manifest cannot be read is listed under its folder; its package names say which plugin it is.
    const names = manifests.flatMap((manifest) =>
      manifest.id === duplicatePluginId(manifest.pluginDirectory) ? packageNamesOf(manifest) : [manifest.name],
    );
    const toDelete = options.deleteData ? await this.dataToDelete(manifests, options.confirmations ?? []) : [];
    await removeFiles();
    await this.stopRemoved(manifests.map((manifest) => manifest.id));
    await this.clearHealthEntries(names);
    for (const plugin of removing) await this.recordPackage(actor, 'plugin.removed', plugin);
    return this.deleteDataOf(toDelete, 'uninstall', actor);
  }

  /**
   * The data summaries of the plugins whose data a removal deletes, checked before anything is removed: protected
   * data needs the plugin's name among `confirmations`, and data the host has no record of cannot be deleted.
   */
  private async dataToDelete(manifests: LoadedPluginManifest[], confirmations: string[]) {
    const summaries = await this.pluginData.summariesOf(manifests);
    for (const summary of summaries) {
      if (!summary.hasData && !summary.storageUnknown) continue;
      this.pluginData.assertDeletable(
        summary,
        confirmations.find((name) => name === summary.pluginName),
      );
    }
    return summaries.filter((summary) => summary.hasData);
  }

  private async deleteDataOf(
    summaries: PluginDataSummary[],
    source: 'uninstall' | 'removed-plugin',
    actor: AuditActor | undefined,
  ): Promise<PluginRemovalResult> {
    const incomplete: string[] = [];
    for (const summary of summaries) {
      // Every plugin's delete runs and is audited, whatever happened to the one before.
      const deletion = await this.pluginData.deleteData(summary).catch(() => ({
        pluginName: summary.pluginName,
        pluginId: summary.pluginId,
        tables: 0,
        readers: 0,
        bleEndpoints: 0,
        protected: summary.protected,
        complete: false,
      }));
      if (!deletion.complete) incomplete.push(summary.pluginName ?? summary.pluginId);
      await this.record(
        actor,
        'plugin.data_deleted',
        auditSubjectKeyId(summary.pluginName ?? summary.pluginId),
        'plugin-package',
        {
          pluginId: deletion.pluginId,
          ...(summary.pluginName ? { pluginName: summary.pluginName } : {}),
          tables: deletion.tables,
          readers: deletion.readers,
          bleEndpoints: deletion.bleEndpoints,
          protected: deletion.protected ? 1 : 0,
          source,
        },
        deletion.complete ? 'succeeded' : 'failed',
      );
    }
    return { dataDeletionIncomplete: incomplete };
  }

  /** The data of plugins that are no longer installed. */
  listRemovedPluginData(): Promise<PluginDataSummary[]> {
    return this.pluginData.listRemoved();
  }

  /** Deletes the data of a plugin that is no longer installed; protected data needs its name as `confirmation`. */
  async deleteRemovedPluginData(
    pluginId: string,
    confirmation: string | undefined,
    actor?: AuditActor,
  ): Promise<PluginRemovalResult> {
    const summary = await this.pluginData.findRemoved(pluginId);
    this.pluginData.assertDeletable(summary, confirmation);
    return this.deleteDataOf([summary], 'removed-plugin', actor);
  }

  private manifestsOf(packages: Array<Pick<InstalledNpmPlugin, 'installPath'>>) {
    const directories = new Set(packages.map((plugin) => plugin.installPath));
    return PluginService.getDiscoveredPlugins().filter((manifest) => directories.has(manifest.pluginDirectory));
  }

  /** The removed plugins' health entries go, so no door stays blocked by a plugin that is gone. */
  private async clearHealthEntries(pluginNames: string[]) {
    for (const name of pluginNames) await this.pluginUninstall.clearHealthEntries(name);
  }

  /** Stops the reader and BLE use of the removed packages' still running code (by plugin id, read before removal). */
  private async stopRemoved(pluginIds: string[]) {
    for (const id of pluginIds) await this.pluginUninstall.stopRemovedPlugin(id);
  }

  async addRegistry(body: AddPluginRegistryDto, actor: AuditActor) {
    const registry = await this.npmPluginService.addRegistry(body);
    await this.record(actor, 'plugin.registry_added', auditSubjectKeyId(registry.id), 'plugin-registry', {
      registryId: registry.id,
      registryName: registry.name,
      registryUrl: safeAuditOrigin(registry.url),
    });
    return registry;
  }

  async testRegistry(registryId: string, actor: AuditActor) {
    await this.npmPluginService.testRegistry(registryId);
    await this.record(actor, 'plugin.registry_tested', auditSubjectKeyId(registryId), 'plugin-registry', {
      registryId,
    });
  }

  async removeRegistry(registryId: string, actor: AuditActor) {
    await this.npmPluginService.removeRegistry(registryId);
    await this.record(actor, 'plugin.registry_removed', auditSubjectKeyId(registryId), 'plugin-registry', {
      registryId,
    });
  }

  async retryPlugin(pluginId: string, actor: AuditActor) {
    const plugin = PluginService.getManifestById(pluginId);
    if (!plugin) {
      throw new NotFoundException('Plugin not found');
    }
    if (!PluginService.isPluginQuarantined(plugin)) {
      throw new BadRequestException('Plugin is not disabled');
    }

    PluginService.clearPluginQuarantine(plugin.pluginDirectory);
    await this.record(actor, 'plugin.retry_requested', auditSubjectKeyId(plugin.name), 'plugin-package', {
      ...auditPluginIdentity(plugin),
      pluginId,
      restartRequested: 1,
    });
    this.pluginService.requestRestart();
  }

  /** Restarts the API process, which applies every pending plugin change. Allowed when none is pending. */
  async restart(actor: AuditActor) {
    await this.record(actor, 'plugin.restart_requested', 1, 'plugin-system', {
      pendingChanges: isPluginRestartRequired() ? 1 : 0,
      restartRequested: 1,
    });
    this.pluginService.requestRestart();
  }

  async uploadPlugin(file: FileUpload, actor?: AuditActor) {
    const plugin = await this.pluginService.uploadPlugin(file);
    await this.record(actor, 'plugin.zip_uploaded', auditSubjectKeyId(plugin.name), 'plugin-package', {
      ...auditPluginIdentity(plugin),
      restartRequested: 1,
    });
    return plugin;
  }

  /** The data a plugin keeps when it is removed (and whether deleting it needs a typed confirmation). */
  async pluginDataOf(pluginId: string): Promise<PluginDataSummary> {
    const plugin = PluginService.getManifestById(pluginId);
    if (!plugin) throw new NotFoundException('Plugin not found');
    return this.pluginData.summaryOf(plugin);
  }

  /**
   * An npm-installed plugin is removed as a package; an uploaded one by deleting its directory. Either way its data
   * is kept, unless `deleteData` asks for it to be deleted too (the same for both).
   */
  async deletePlugin(
    pluginId: string,
    actor?: AuditActor,
    options: { deleteData?: boolean; confirmation?: string } = {},
  ): Promise<PluginRemovalResult> {
    const plugin = PluginService.getManifestById(pluginId);
    const installed =
      this.npmPluginService.findInstalledByPluginId(pluginId) ??
      (plugin
        ? this.npmPluginService.listInstalled().find(({ installPath }) => installPath === plugin.pluginDirectory)
        : undefined);
    const removalOptions: PluginRemovalOptions = {
      deleteData: options.deleteData,
      confirmations: options.confirmation === undefined ? [] : [options.confirmation],
    };
    if (installed) {
      return this.removePackages([installed], removalOptions, actor, () =>
        this.npmPluginService.removeInstalled(installed.name),
      );
    }
    const toDelete =
      plugin && options.deleteData ? await this.dataToDelete([plugin], removalOptions.confirmations ?? []) : [];
    await this.pluginUninstall.deletePlugin(pluginId);
    await this.record(actor, 'plugin.zip_deleted', auditSubjectKeyId(plugin?.name ?? pluginId), 'plugin-package', {
      ...auditPluginIdentity(plugin),
      pluginId,
      restartRequested: 1,
    });
    return this.deleteDataOf(toDelete, 'uninstall', actor);
  }

  /**
   * Runs an install or replacement and records its lifecycle state (integrity, migration, activation,
   * rollback) as the operation filled it in, also when it fails. The operation marks the restart its changes need;
   * `onRestartRequired` also tells an unattended caller, which has no administrator to trigger it.
   */
  private async installWithAudit(
    actor: AuditActor | undefined,
    action: PluginAuditAction,
    packageName: string,
    requestedSpec: string,
    operation: (state: NpmPluginAuditState) => Promise<InstalledNpmPlugin>,
    before?: InstalledNpmPlugin,
    onRestartRequired?: () => void,
  ) {
    const state: NpmPluginAuditState = {
      ...(actor
        ? {
            context: {
              operationId: randomUUID(),
              actorId: actor.id,
              authenticationMethod: actor.authenticationMethod ?? undefined,
              apiTokenId: actor.apiTokenId ?? undefined,
            },
          }
        : {}),
      packageName,
      requestedSpec: safeRequestedSpec(requestedSpec),
      ...(before ? { oldVersion: before.version } : {}),
      integrityResult: 'not-checked',
      provenanceResult: 'not-verified',
      migrationOutcome: 'not-run',
      activationOutcome: 'not-attempted',
      restartRequested: 0,
      rollbackOutcome: 'not-needed',
    };
    const lifecycle = () => ({
      ...lifecycleDetails(state),
      ...(state.registryUrl ? { registryUrl: safeAuditOrigin(state.registryUrl) } : {}),
    });
    const subjectId = auditSubjectKeyId(packageName);
    try {
      const installed = await operation(state);
      const outcome = installed.state === 'quarantined' ? 'failed' : 'succeeded';
      await this.record(actor, action, subjectId, 'plugin-package', lifecycle(), outcome, state.context?.operationId);
      if (state.context && state.restartRequested) onRestartRequired?.();
      return installed;
    } catch (error) {
      await this.record(actor, action, subjectId, 'plugin-package', lifecycle(), 'failed', state.context?.operationId);
      if (state.context && state.restartRequested) onRestartRequired?.();
      throw error;
    }
  }

  private async recordPackage(actor: AuditActor | undefined, action: PluginAuditAction, installed: InstalledNpmPlugin) {
    const removed = action === 'plugin.removed';
    await this.record(actor, action, auditSubjectKeyId(installed.name), 'plugin-package', {
      packageName: installed.name,
      ...(removed ? { oldVersion: installed.version } : { newVersion: installed.version }),
      requestedSpec: safeRequestedSpec(installed.requestedSpec),
      registryId: installed.registryId,
      registryUrl: safeAuditOrigin(installed.registryUrl),
      updateOverride: installed.updateOverride ?? 'inherit',
      ...(removed
        ? {
            activationOutcome: 'removed',
            restartRequested: 1,
            migrationOutcome: 'not-applicable',
            rollbackOutcome: 'not-needed',
            permissionAdditions: '[]',
            permissionRemovals: JSON.stringify(installed.permissions),
          }
        : {}),
      ...(installed.updateCheck
        ? { candidate: installed.updateCheck.candidate ?? '', checkState: installed.updateCheck.state }
        : {}),
    });
  }

  private async record(
    actor: AuditActor | undefined,
    action: PluginAuditAction,
    subjectId: number,
    subjectType: 'plugin-package' | 'plugin-registry' | 'plugin-policy' | 'plugin-system',
    details: AuditDetails,
    outcome: 'succeeded' | 'failed' = 'succeeded',
    operationId?: string,
  ) {
    // Without an actor nothing is audited; the system actor (no user id) is one.
    if (!actor) return;
    await this.audit.record({
      domain: 'administration',
      action,
      ...(operationId ? { operationId } : {}),
      actor,
      subject: { type: subjectType, id: subjectId },
      outcome,
      details,
    });
  }
}

function lifecycleDetails(state: NpmPluginAuditState): AuditDetails {
  const { context, ...details } = state;
  void context;
  return details;
}
