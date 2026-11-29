import { BadRequestException, NotFoundException } from '@nestjs/common';

import { existsSync, readFileSync } from 'fs';

import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';

import { join } from 'path';

import { PluginMigrationService } from '../plugin-migration.service';
import { assertBundleCompatible } from '../runtime/plugin-compatibility';
import { assertInstallableNamespace } from '../plugin-storage/storage-loader';

import { LoadedPluginManifest } from '../plugin.manifest';

import { PluginService } from '../plugin.service';

import { parseNpmPluginPackage } from './contract-validation';

import {
  InstalledNpmPlugin,
  NpmPluginAuditState,
  PackageVersion,
  PreparedPlugin,
  Registry,
  distIntegrity,
  extractTarball,
  pluginDirectory,
  registryPublisher,
  samePermissions,
  validateEntries,
  verifyIntegrity,
  UPDATE_SETTINGS_VERSION,
} from './package-models';

import { NpmPackageCatalog } from './package-catalog';

import { NpmPluginState } from './plugin-state';

import { NpmRegistryAccess } from './registry-access';

/** Downloads, verifies and unpacks a package version into a staging directory, ready to activate. */
export class NpmPackagePreparation {
  constructor(
    private readonly registry: NpmRegistryAccess,
    private readonly catalog: NpmPackageCatalog,
    private readonly state: NpmPluginState,
  ) {}

  async prepareInstallFromRegistry(
    name: string,
    version: string,
    registry: Registry,
    replacing?: InstalledNpmPlugin,
    approvedPermissionAdditions: string[] = [],
    requestedSpec = version,
    resolvedMetadata?: {
      versions?: Record<string, PackageVersion>;
      publisher?: unknown;
      _npmUser?: unknown;
      maintainers?: unknown;
    },
    audit?: NpmPluginAuditState,
    /** Only reads the package (install planning): its storage declaration is checked by the install itself. */
    inspectOnly = false,
  ): Promise<PreparedPlugin> {
    if (audit)
      Object.assign(audit, {
        newVersion: version,
        registryId: registry.id,
        registryUrl: registry.url,
        ...(replacing ? { oldVersion: replacing.version } : {}),
      });
    const metadata =
      resolvedMetadata ??
      ((await this.catalog.packageMetadata(name, registry.id)) as {
        versions?: Record<string, PackageVersion>;
        publisher?: unknown;
        _npmUser?: unknown;
        maintainers?: unknown;
      });
    const packageVersion = metadata.versions?.[version];
    if (!packageVersion || packageVersion.version !== version) throw new NotFoundException('Package version not found');
    if (!packageVersion.dist.integrity && !packageVersion.dist.shasum)
      throw new BadRequestException('Registry did not provide tarball integrity metadata');

    const tarball = await this.registry.download(packageVersion.dist.tarball, registry);
    verifyIntegrity(tarball, packageVersion.dist);
    if (audit)
      Object.assign(audit, {
        integrityResult: 'verified',
        integrity: distIntegrity(packageVersion.dist),
      });
    await mkdir(PluginService.PLUGIN_PATH, { recursive: true });
    const staging = await mkdtemp(join(PluginService.PLUGIN_PATH, '.npm-staging-'));
    try {
      await extractTarball(tarball, staging);
      const source = join(staging, 'package');
      const packageJsonPath = join(source, 'package.json');
      if (!existsSync(packageJsonPath)) throw new BadRequestException('Tarball does not contain package/package.json');
      const { pkg, manifest } = parseNpmPluginPackage(
        JSON.parse(readFileSync(packageJsonPath, 'utf8')),
        this.catalog.hostVersion(),
      );
      if (manifest.name !== name || manifest.version !== version)
        throw new BadRequestException('Tarball package identity does not match the requested package');
      validateEntries(source, manifest);
      // The bundle is read, not run: a database import refuses the package before any of its code loads, and so
      // does a storage namespace another installed plugin has. The storage check below then loads the backend entry
      // (as a replacement always has); nothing outside the staging directory is written before it.
      try {
        if (manifest.main.backend) assertBundleCompatible(name, join(source, manifest.main.backend.directory));
        assertInstallableNamespace(manifest, () => PluginService.getPlugins());
      } catch (error) {
        throw new BadRequestException((error as Error).message);
      }
      await writeFile(join(source, 'plugin.json'), JSON.stringify(manifest));

      if (audit)
        Object.assign(audit, {
          permissionAdditions: JSON.stringify(
            manifest.permissions.filter((permission) => !replacing?.permissions.includes(permission)),
          ),
          permissionRemovals: JSON.stringify(
            (replacing?.permissions ?? []).filter(
              (permission) => !manifest.permissions.some((value) => value === permission),
            ),
          ),
        });
      if (replacing) {
        const permissionAdditions = manifest.permissions.filter(
          (permission) => !replacing.permissions.includes(permission),
        );
        if (!samePermissions(permissionAdditions, approvedPermissionAdditions)) {
          throw new BadRequestException(
            `Permission approval required for: ${permissionAdditions.join(', ') || 'none'}`,
          );
        }
      }
      if (!inspectOnly) await assertStorageAccepted(manifest as LoadedPluginManifest, source, Boolean(replacing));

      const publisher = registryPublisher(packageVersion) ?? registryPublisher(metadata);
      const classification = this.state.classification.classify(name, registry.url);
      if (audit) audit.classification = classification.kind;
      const installed: InstalledNpmPlugin = {
        dependencies: manifest.dependencies ?? [],
        name,
        version,
        requestedSpec,
        registryId: registry.id,
        registryUrl: registry.url,
        integrity: distIntegrity(packageVersion.dist),
        installPath: pluginDirectory(name),
        permissions: manifest.permissions,
        compatibility: { host: pkg.attraccess.host, sdk: pkg.attraccess.sdk },
        state: 'active',
        installedAt: replacing?.installedAt ?? new Date().toISOString(),
        activatedAt: new Date().toISOString(),
        lastError: null,
        classification: classification.kind,
        classificationReason: classification.reason,
        publisher,
        updateOverride: replacing?.updateOverride ?? 'inherit',
        updateCheck: null,
        knownGoodVersion: replacing?.version ?? null,
        updateSettingsVersion: UPDATE_SETTINGS_VERSION,
      };
      return { installed, source, staging };
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    }
  }
}

/**
 * Refuses a package whose storage this host would not load, before anything is written. This loads the package's
 * backend entry to read its declaration. A replacement must also be able to bring the database to its shape; a fresh
 * install would otherwise only fail to load after the restart.
 */
async function assertStorageAccepted(manifest: LoadedPluginManifest, source: string, replacing: boolean) {
  try {
    if (replacing) await PluginMigrationService.assertReplacementMigrationHistory(manifest, source);
    else PluginMigrationService.checkStorageDeclaration(manifest, source);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BadRequestException(`${replacing ? 'Replacement' : 'Installation'} blocked: ${message}`);
  }
}
