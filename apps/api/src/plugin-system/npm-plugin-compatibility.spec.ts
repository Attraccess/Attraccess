import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { NpmPluginService } from './npm-plugin.service';
import { setupNpmPluginFixture } from './npm-plugin.test-fixture';
import { PluginMigrationService } from './plugin-migration.service';
import { PluginService } from './plugin.service';
import { isPluginRestartRequired } from './runtime/restart-required';
import { npmInternals } from './npm/fixtures/compose.test-fixture';
jest.mock('dns/promises', () => ({ lookup: jest.fn() }));

/** npm installs refuse incompatible packages while parsing them: no files, no state row, no plugin code loaded. */
describe('NpmPluginService host compatibility', () => {
  const fixture = setupNpmPluginFixture();
  const name = '@attraccess/legacy';

  /** The registry entry of a version: its package.json (as packed in the tarball) and the tarball's checksum. */
  function versionEntry(version: string, tarball: Buffer, permissions: string[], attraccess = {}) {
    return {
      name,
      version,
      keywords: ['attraccess-plugin'],
      peerDependencies: { '@attraccess/plugins-backend-sdk': '*' },
      attraccess: {
        displayName: name,
        host: '>=2.0.0-0',
        backend: 'dist/index.js',
        permissions,
        sdk: { backend: '*' },
        ...attraccess,
      },
      dist: { tarball: version, shasum: createHash('sha1').update(tarball).digest('hex') },
    };
  }

  function serviceServing(
    tarballs: Record<string, Buffer>,
    entries: Record<string, Record<string, unknown>> = {},
  ): NpmPluginService {
    const service = new NpmPluginService({ getPlainSetting: jest.fn().mockResolvedValue(null) } as never);
    jest.spyOn(npmInternals(service).catalog, 'hostVersion').mockReturnValue('2.0.0');
    const versions = Object.fromEntries(
      Object.entries(tarballs).map(([version, tarball]) => [
        version,
        entries[version] ?? {
          version,
          dist: { tarball: version, shasum: createHash('sha1').update(tarball).digest('hex') },
        },
      ]),
    );
    jest.spyOn(npmInternals(service).catalog, 'packageMetadata').mockResolvedValue({ versions });
    jest.spyOn(npmInternals(service).registry, 'download').mockImplementation(async (url) => tarballs[url]);
    return service;
  }

  const visibleEntries = () => readdirSync(fixture.root).filter((entry) => !entry.startsWith('.'));

  it('refuses an SDK 1.x host range with the plugin name and the migration guide, before any state or file', async () => {
    const tarball = await fixture.packageTarball(name, [], { attraccess: { host: '>=1.0.0' } });
    const service = serviceServing({ '1.2.3': tarball });

    const install = service.install(name, '1.2.3');

    await expect(install).rejects.toBeInstanceOf(BadRequestException);
    await expect(install).rejects.toThrow(/Plugin @attraccess\/legacy .*migrating-to-2/s);
    await expect(install).rejects.toThrow(/declare an attraccess\.host range in package\.json/);
    expect(existsSync(join(fixture.root, '.npm-plugin-state.json'))).toBe(false);
    expect(visibleEntries()).toEqual([]);
    expect(service.listInstalled()).toEqual([]);
  });

  it('refuses a package whose backend bundle imports TypeORM, before any state or file', async () => {
    const tarball = await fixture.packageTarball(name, [], { backendSource: "const orm = require('typeorm');" });
    const service = serviceServing({ '1.2.3': tarball });

    const install = service.install(name, '1.2.3');

    await expect(install).rejects.toBeInstanceOf(BadRequestException);
    await expect(install).rejects.toThrow(
      /Plugin @attraccess\/legacy imports "typeorm" \(in index\.js\).*Migration guide: .*migrating-to-2/s,
    );
    expect(existsSync(join(fixture.root, '.npm-plugin-state.json'))).toBe(false);
    expect(visibleEntries()).toEqual([]);
    expect(service.listInstalled()).toEqual([]);
  });

  it('refuses a package whose storage namespace another installed plugin has, before any state or file', async () => {
    mkdirSync(join(fixture.root, 'attraccess-legacy'));
    writeFileSync(
      join(fixture.root, 'attraccess-legacy', 'plugin.json'),
      JSON.stringify({
        name: 'attraccess_legacy',
        version: '1.0.0',
        main: { backend: { directory: 'dist', entryPoint: 'index.js' } },
        attraccessVersion: { min: '2.0.0-0' },
        permissions: ['PLUGIN_STORAGE'],
      }),
    );
    const tarball = await fixture.packageTarball(name, ['PLUGIN_STORAGE']);
    const service = serviceServing({ '1.2.3': tarball });

    const install = service.install(name, '1.2.3');

    await expect(install).rejects.toBeInstanceOf(BadRequestException);
    await expect(install).rejects.toThrow(
      /Plugin "@attraccess\/legacy" .*namespace "attraccess_legacy" is the one of the installed plugin "attraccess_legacy"/,
    );
    expect(existsSync(join(fixture.root, '.npm-plugin-state.json'))).toBe(false);
    expect(visibleEntries()).toEqual(['attraccess-legacy']);
    expect(service.listInstalled()).toEqual([]);
  });

  /** A CommonJS backend entry declaring one table, as the host names it or as a 1.x release did (`physicalName`). */
  const storageBackend = (physicalName?: string) => `
    const { definePluginStorage, f, step, table } = require('@attraccess/plugins-backend-sdk');
    const things = table({ id: f.id() }, ${JSON.stringify({ physicalName })});
    module.exports = {
      default: {
        storage: definePluginStorage({
          tables: { things },
          migrations: [{ version: 1, name: 'baseline', steps: [step.createTable('things', things)] }],
          ${physicalName ? "adoption: { legacyMigrations: ['Baseline1700000000000'] }," : ''}
        }),
      },
    };
  `;

  it('refuses a fresh install whose storage declaration the host would refuse, before any state or file', async () => {
    const tarball = await fixture.packageTarball(name, ['PLUGIN_STORAGE'], {
      backendSource: storageBackend('plugin_legacy_things'),
    });
    const service = serviceServing({ '1.2.3': tarball });

    const install = service.install(name, '1.2.3');

    await expect(install).rejects.toBeInstanceOf(BadRequestException);
    await expect(install).rejects.toThrow(
      'Installation blocked: Plugin "@attraccess/legacy" storage declaration is invalid: physicalName ' +
        '"plugin_legacy_things" must start with "plugin_attraccess_legacy_" or "attraccess_legacy_"',
    );
    expect(existsSync(join(fixture.root, '.npm-plugin-state.json'))).toBe(false);
    expect(readdirSync(fixture.root)).toEqual([]);
    expect(service.listInstalled()).toEqual([]);
    expect(PluginService.prototype.requestRestart).not.toHaveBeenCalled();
    expect(isPluginRestartRequired()).toBe(false);
  });

  /** What a refused fresh install must leave: no state, no files, no restart. */
  function expectNothingInstalled(service: NpmPluginService) {
    expect(existsSync(join(fixture.root, '.npm-plugin-state.json'))).toBe(false);
    expect(readdirSync(fixture.root)).toEqual([]);
    expect(service.listInstalled()).toEqual([]);
    expect(PluginService.prototype.requestRestart).not.toHaveBeenCalled();
    expect(isPluginRestartRequired()).toBe(false);
  }

  const invalidStorage =
    'Installation blocked: Plugin "@attraccess/legacy" storage declaration is invalid: physicalName ' +
    '"plugin_legacy_things" must start with "plugin_attraccess_legacy_" or "attraccess_legacy_"';

  it('refuses at install a package whose registry metadata (as npm serves it) passed the plan', async () => {
    const tarball = await fixture.packageTarball(name, ['PLUGIN_STORAGE'], {
      backendSource: storageBackend('plugin_legacy_things'),
    });
    const service = serviceServing(
      { '1.2.3': tarball },
      { '1.2.3': versionEntry('1.2.3', tarball, ['PLUGIN_STORAGE']) },
    );
    const plan = await service.installPlan(name, '1.2.3');
    expect(plan.plugins).toEqual([expect.objectContaining({ name, action: 'install' })]);

    const install = service.install(name, '1.2.3', undefined, undefined, plan.token);

    await expect(install).rejects.toBeInstanceOf(BadRequestException);
    await expect(install).rejects.toThrow(invalidStorage);
    expectNothingInstalled(service);
  });

  it('refuses a license-gated package whose storage declaration the host would refuse, without a license', async () => {
    const tarball = await fixture.packageTarball(name, ['PLUGIN_STORAGE'], {
      attraccess: { license: { required: true, modules: ['legacy'] } },
      backendSource: storageBackend('plugin_legacy_things'),
    });
    const service = serviceServing({ '1.2.3': tarball });

    await expect(service.install(name, '1.2.3')).rejects.toThrow(invalidStorage);
    expectNothingInstalled(service);
  });

  it('does not read the storage declaration of a package without the PLUGIN_STORAGE permission', async () => {
    const tarball = await fixture.packageTarball(name, [], { backendSource: storageBackend('plugin_legacy_things') });
    const service = serviceServing({ '1.2.3': tarball });

    await expect(service.install(name, '1.2.3')).resolves.toMatchObject({ name, version: '1.2.3' });
  });

  it('refuses a dependency tree when a dependency has a storage declaration the host would refuse', async () => {
    const root = '@attraccess/root';
    const dependency = await fixture.packageTarball(name, ['PLUGIN_STORAGE'], {
      backendSource: storageBackend('plugin_legacy_things'),
    });
    const rootTarball = await fixture.packageTarball(root, [], {
      attraccess: { dependencies: [{ name, version: '^1.0.0', required: true }] },
    });
    const service = serviceServing({});
    const archives: Record<string, Buffer> = { [`${name}/1.2.3`]: dependency, [`${root}/1.2.3`]: rootTarball };
    const entry = (packageName: string, permissions: string[], attraccess = {}) => ({
      ...versionEntry('1.2.3', archives[`${packageName}/1.2.3`], permissions, attraccess),
      name: packageName,
      dist: {
        tarball: `${packageName}/1.2.3`,
        shasum: createHash('sha1').update(archives[`${packageName}/1.2.3`]).digest('hex'),
      },
    });
    const metadata: Record<string, unknown> = {
      [name]: { versions: { '1.2.3': entry(name, ['PLUGIN_STORAGE']) } },
      [root]: {
        versions: {
          '1.2.3': entry(root, [], {
            displayName: root,
            dependencies: [{ name, version: '^1.0.0', required: true }],
          }),
        },
      },
    };
    jest.spyOn(npmInternals(service).catalog, 'packageMetadata').mockImplementation(async (n) => metadata[n] as never);
    jest.spyOn(npmInternals(service).registry, 'download').mockImplementation(async (url) => archives[url]);
    const plan = await service.installPlan(root, '1.2.3');
    expect(plan.plugins.map(({ name: planned, action }) => [planned, action])).toEqual([
      [name, 'install'],
      [root, 'install'],
    ]);

    const install = service.install(root, '1.2.3', undefined, undefined, plan.token);

    await expect(install).rejects.toBeInstanceOf(BadRequestException);
    await expect(install).rejects.toThrow(invalidStorage);
    expectNothingInstalled(service);
  });

  it('installs a package whose storage declaration the host accepts', async () => {
    const tarball = await fixture.packageTarball(name, ['PLUGIN_STORAGE'], {
      backendSource: storageBackend(),
    });
    const service = serviceServing({ '1.2.3': tarball });

    await expect(service.install(name, '1.2.3')).resolves.toMatchObject({ name, version: '1.2.3' });

    expect(service.listInstalled()).toEqual([expect.objectContaining({ name, version: '1.2.3' })]);
  });

  it('keeps the replacement message for a replacement whose storage declaration the host refuses', async () => {
    const current = await fixture.packageTarball(name);
    const replacement = await fixture.packageTarball(name, ['PLUGIN_STORAGE'], {
      version: '1.3.0',
      backendSource: storageBackend('plugin_legacy_things'),
    });
    const service = serviceServing(
      { '1.2.3': current, '1.3.0': replacement },
      {
        '1.2.3': versionEntry('1.2.3', current, []),
        '1.3.0': versionEntry('1.3.0', replacement, ['PLUGIN_STORAGE']),
      },
    );
    await service.install(name, '1.2.3');

    await expect(service.replaceInstalled(name, '1.3.0', ['PLUGIN_STORAGE'])).rejects.toThrow(
      /^Replacement blocked: Plugin "@attraccess\/legacy" storage declaration is invalid: physicalName/,
    );

    expect(service.listInstalled()).toEqual([expect.objectContaining({ name, version: '1.2.3' })]);
  });

  it('plans a package from a distribution-only registry without loading its code; the install refuses it', async () => {
    const tarball = await fixture.packageTarball(name, ['PLUGIN_STORAGE'], {
      backendSource: storageBackend('plugin_legacy_things'),
    });
    // Without `attraccess` in the metadata the plan reads the package from its tarball.
    const service = serviceServing({ '1.2.3': tarball });
    const declaration = jest.spyOn(PluginMigrationService, 'checkStorageDeclaration');

    const plan = await service.installPlan(name, '1.2.3');

    expect(plan.plugins).toEqual([expect.objectContaining({ name, action: 'install' })]);
    expect(declaration).not.toHaveBeenCalled();
    await expect(service.install(name, '1.2.3', undefined, undefined, plan.token)).rejects.toThrow(invalidStorage);
    expectNothingInstalled(service);
  });

  it.each([
    ['requests the removed DATABASE_ACCESS permission', ['DATABASE_ACCESS'], {}, 'DATABASE_ACCESS permission'],
    [
      'declares persistence.backends',
      [],
      { persistence: { backends: ['sqlite'] } },
      'declares attraccess.persistence in package.json',
    ],
    [
      'ships a TypeORM migrations entry',
      [],
      { migrations: 'dist/migrations.js' },
      'migrations entry (attraccess.migrations in package.json)',
    ],
  ])(
    'refuses a package that %s with the plugin name and the migration guide, before any state or file',
    async (_case, permissions, attraccess, message) => {
      const tarball = await fixture.packageTarball(name, permissions, { attraccess });
      const service = serviceServing({ '1.2.3': tarball });

      const install = service.install(name, '1.2.3');

      await expect(install).rejects.toBeInstanceOf(BadRequestException);
      await expect(install).rejects.toThrow(message);
      await expect(install).rejects.toThrow(/Plugin @attraccess\/legacy .*migrating-to-2/s);
      await expect(install).rejects.not.toThrow(/plugin\.json|main\.migrations/);
      expect(existsSync(join(fixture.root, '.npm-plugin-state.json'))).toBe(false);
      expect(visibleEntries()).toEqual([]);
    },
  );

  it('refuses a replacement that still uses database access without reading its storage history', async () => {
    const current = await fixture.packageTarball(name);
    const replacement = await fixture.packageTarball(name, ['DATABASE_ACCESS'], { version: '1.3.0' });
    const service = serviceServing(
      { '1.2.3': current, '1.3.0': replacement },
      {
        '1.2.3': versionEntry('1.2.3', current, []),
        '1.3.0': versionEntry('1.3.0', replacement, ['DATABASE_ACCESS']),
      },
    );
    await service.install(name, '1.2.3');
    const history = jest.spyOn(PluginMigrationService, 'assertReplacementMigrationHistory');

    await expect(service.replaceInstalled(name, '1.3.0', ['DATABASE_ACCESS'])).rejects.toThrow(
      'DATABASE_ACCESS permission',
    );

    expect(history).not.toHaveBeenCalled();
    expect(service.listInstalled()).toEqual([expect.objectContaining({ name, version: '1.2.3' })]);
  });
});
