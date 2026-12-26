/**
 * CI guard: loads every official plugin (the `tag:type:plugin` projects) in a real API host under its npm package
 * name, the way a host installs it from the marketplace. Built by `webpack.config.verify-plugins.js`; it never ships.
 * It has two sources for the packages:
 *
 * - `pnpm nx run api:verify-packed-plugins` takes the tarballs the `pack` targets left in the plugin dist folders: what
 *   this checkout would publish. It runs on pull requests, nightly and at release.
 * - `pnpm nx run api:verify-published-plugins --dist-tag=<tag> [--replaced=<name>@<version>,…]` downloads the builds
 *   a dist-tag of registry.npmjs.org points at: what users get from the marketplace. The first guard cannot see these:
 *   a package published from an older commit can be one this host refuses. A package or dist-tag that is not on npm is
 *   skipped and named. `--replaced` names what the run has just published, with the version the dist-tag named before;
 *   the guard waits until npm no longer serves that version, because npm's CDN can lag behind a publish. It runs nightly (`next` and `latest` in jobs of their own,
 *   without blocking the publish) and at release (`latest`, in a read-only job the image builds wait for).
 *
 * Install goes through `NpmPluginService.install` with no spec (so the host channel decides, as in the marketplace);
 * only the registry's network I/O is answered from the tarballs. Then the host's own `bootstrap()` runs (core and
 * plugin migrations on PostgreSQL, plugin discovery, `AppModule`) and every installed plugin has to be loaded without
 * a load error or quarantine. `pack-test` only inspects the tarball, so it cannot see what the host refuses at install
 * or load time, for example storage declarations that are invalid under the npm package name.
 *
 * Licensed plugins load because this script grants the license modules they declare; the host's license check is not
 * part of it, but their storage compilation and migrations run.
 *
 * Needs a PostgreSQL server with an administrative connection in TEST_DATABASE_URL (or DATABASE_URL); the guard
 * creates and drops a database of its own.
 */
import { createHash, randomBytes } from 'crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { Client } from 'pg';
import * as tar from 'tar';
import { REMOVED_VARIABLES } from './main-secret/moved-variables';
import { NPM_REGISTRY, type NpmDist } from './verify-plugins/npm-published-package';
import { collectPublishedPlugins, guardSource, USAGE, type DownloadedPlugin } from './verify-plugins/published-plugins';

const REPO_ROOT = resolve(__dirname, '../../..');
const PLUGINS_ROOT = join(REPO_ROOT, 'apps/plugins');
type GuardedPlugin = {
  name: string;
  version: string;
  /** Names the checked build in the output. */
  label: string;
  tarball: Buffer;
  dist: Pick<NpmDist, 'integrity' | 'shasum'>;
  manifest: Record<string, unknown>;
  licenseModules: string[];
};

type PluginManifest = Record<string, unknown> & {
  name: string;
  version: string;
  attraccess?: { license?: { modules?: string[] } };
};

/** The official plugin projects: those tagged `type:plugin`. */
function pluginProjects(): string[] {
  const projects = readdirSync(PLUGINS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(PLUGINS_ROOT, entry.name, 'project.json')))
    .map((entry) => entry.name)
    .filter((name) => {
      const project = JSON.parse(readFileSync(join(PLUGINS_ROOT, name, 'project.json'), 'utf8')) as {
        tags?: string[];
      };
      return project.tags?.includes('type:plugin');
    });
  if (projects.length === 0) throw new Error('no official plugin projects found');
  return projects;
}

const npmName = (project: string) => `@attraccess/plugin-${project}`;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function packageJsonOf(tarball: Buffer): Promise<PluginManifest> {
  const unpacked = mkdtempSync(join(tmpdir(), 'guarded-plugin-'));
  try {
    const file = join(unpacked, 'package.tgz');
    writeFileSync(file, tarball);
    await tar.x({ file, cwd: unpacked, filter: (path) => path === 'package/package.json' });
    return JSON.parse(readFileSync(join(unpacked, 'package/package.json'), 'utf8')) as PluginManifest;
  } finally {
    rmSync(unpacked, { recursive: true, force: true });
  }
}

/** The plugin in `tarball`, checked to carry the npm name of its project. `from` says where the tarball came from. */
async function guardedPlugin(
  project: string,
  tarball: Buffer,
  dist: GuardedPlugin['dist'],
  from: { distTag: string } | 'packed',
): Promise<GuardedPlugin> {
  const manifest = await packageJsonOf(tarball);
  // The marketplace installs official plugins under this name, and their storage names derive from it.
  if (manifest.name !== npmName(project))
    throw new Error(
      from === 'packed'
        ? `apps/plugins/${project} packs as ${manifest.name}, not ${npmName(project)}`
        : `the tarball npm serves for ${npmName(project)} (dist-tag ${from.distTag}) is named ${manifest.name}`,
    );
  const label = `${manifest.name}@${manifest.version}`;
  return {
    name: manifest.name,
    version: manifest.version,
    label: from === 'packed' ? label : `${label} (dist-tag ${from.distTag})`,
    tarball,
    dist,
    manifest,
    licenseModules: manifest.attraccess?.license?.modules ?? [],
  };
}

/** The tarball the `pack` target of `project` left in its dist folder. A plugin without one would go unchecked. */
async function readPackedPlugin(project: string): Promise<GuardedPlugin> {
  const dist = join(PLUGINS_ROOT, project, 'dist');
  const files = existsSync(dist) ? readdirSync(dist).filter((file) => file.endsWith('.tgz')) : [];
  if (files.length !== 1)
    throw new Error(`apps/plugins/${project}/dist has ${files.length} tarballs; run the pack target of ${project}`);
  const tarball = readFileSync(join(dist, files[0]));
  return guardedPlugin(
    project,
    tarball,
    {
      integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}`,
      shasum: createHash('sha1').update(tarball).digest('hex'),
    },
    'packed',
  );
}

/** The plugins to check, the failures found before the host is involved, and lines for the closing summary. */
type Selection = { plugins: GuardedPlugin[]; failures: string[]; notes: string[] };

async function readPackedPlugins(): Promise<Selection> {
  const plugins: GuardedPlugin[] = [];
  for (const project of pluginProjects()) plugins.push(await readPackedPlugin(project));
  return { plugins, failures: [], notes: [] };
}

async function publishedPlugin(downloaded: DownloadedPlugin, distTag: string): Promise<GuardedPlugin> {
  const { integrity, shasum } = downloaded.dist;
  const plugin = await guardedPlugin(downloaded.project, downloaded.tarball, { integrity, shasum }, { distTag });
  if (plugin.version !== downloaded.version)
    throw new Error(`${plugin.label}: npm serves it as version ${downloaded.version}`);
  return plugin;
}

/** The build of every official plugin that `distTag` points at on npm. The install verifies npm's integrity data. */
async function readPublishedPlugins(distTag: string, replaced: Map<string, string | null>): Promise<Selection> {
  const projects = pluginProjects().map((project) => ({ project, name: npmName(project) }));
  const { downloaded, skipped, failures } = await collectPublishedPlugins(projects, distTag, replaced);
  const plugins: GuardedPlugin[] = [];
  for (const found of downloaded) {
    try {
      plugins.push(await publishedPlugin(found, distTag));
    } catch (error) {
      failures.push(`${found.name} (dist-tag ${distTag}): ${errorText(error)}`);
    }
  }
  const notes = [
    `Checked on dist-tag ${distTag}: ${plugins.map((plugin) => plugin.label).join(', ') || 'nothing'}.`,
    ...(skipped.length > 0 ? [`Skipped, not on npm: ${skipped.join('; ')}.`] : []),
  ];
  // eslint-disable-next-line no-console
  console.log(notes.join('\n'));
  return { plugins, failures, notes };
}

function tarballUrl(plugin: GuardedPlugin): string {
  return `${NPM_REGISTRY}/${plugin.name}/-/${plugin.name.split('/')[1]}-${plugin.version}.tgz`;
}

/** The registry document served for the package: the tarball is both its `latest` and its `next` build. */
function registryDocument(plugin: GuardedPlugin) {
  return {
    name: plugin.name,
    'dist-tags': { latest: plugin.version, next: plugin.version },
    versions: {
      [plugin.version]: {
        ...plugin.manifest,
        dist: { ...plugin.dist, tarball: tarballUrl(plugin) },
      },
    },
    time: { [plugin.version]: new Date().toISOString() },
  };
}

const settingsStore = {
  getPlainSetting: async () => undefined,
  getSecretSetting: async () => ({ configured: false, value: null }),
  setPlainSetting: async () => undefined,
  setSecretSetting: async () => undefined,
};

async function withDatabase<T>(work: (url: string) => Promise<T>): Promise<T> {
  const adminUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!adminUrl) throw new Error('TEST_DATABASE_URL (an administrative PostgreSQL connection URL) is required');
  // A killed run leaves it to the cleanup of the API tests (TEST_DATABASE in test-utils/test-database-server.ts).
  const name = `att_packed_plugins_${randomBytes(4).toString('hex')}`;
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  try {
    return await work(url.toString());
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => undefined);
    await admin.end();
  }
}

/** The environment of the host under test. Must be complete before any host module loads. */
function prepareHostEnvironment(workDir: string, databaseUrl: string, channel: 'latest' | 'next'): string {
  const pluginDir = join(workDir, 'plugins');
  Object.assign(process.env, {
    DATABASE_URL: databaseUrl,
    DATABASE_TYPE: 'postgres',
    PLUGIN_DIR: pluginDir,
    STORAGE_ROOT: join(workDir, 'storage'),
    ATTRACCESS_PLUGIN_CHANNEL: channel,
    // A throwaway host: it must not register at the license server or send telemetry.
    LICENSE_SERVER_ENABLED: 'false',
    TELEMETRY_ENABLED: 'false',
  });
  // The caller's shell must not decide how the host under test runs.
  for (const name of ['DISABLE_PLUGINS', 'VALKEY_URL', 'PORT', 'MAIN_SECRET_DIR', ...REMOVED_VARIABLES])
    delete process.env[name];
  return pluginDir;
}

function lookUp(plugins: Map<string, GuardedPlugin>, url: string): GuardedPlugin {
  const plugin = plugins.get(url);
  if (!plugin) throw new Error(`unexpected registry request ${url}`);
  return plugin;
}

/** Answers the registry's network I/O from the tarballs. Nothing else of the install is replaced. */
async function answerRegistryFromTarballs(plugins: GuardedPlugin[]): Promise<void> {
  const { NpmRegistryAccess } = await import('./plugin-system/npm/registry-access');
  const documents = new Map(plugins.map((plugin) => [`${NPM_REGISTRY}/${encodeURIComponent(plugin.name)}`, plugin]));
  const downloads = new Map(plugins.map((plugin) => [tarballUrl(plugin), plugin]));
  NpmRegistryAccess.prototype.getJson = async (url: string) => registryDocument(lookUp(documents, url));
  NpmRegistryAccess.prototype.download = async (url: string) => lookUp(downloads, url).tarball;
}

/** A fresh install of every plugin, with no spec, the way the marketplace installs it. */
async function installAll(plugins: GuardedPlugin[], pluginDir: string) {
  const { NpmPluginService } = await import('./plugin-system/npm-plugin.service');
  const { PluginService } = await import('./plugin-system/plugin.service');
  // Installing asks the host to restart; this process keeps going.
  PluginService.prototype.requestRestart = () => undefined;
  PluginService.configure({ PLUGIN_DIR: pluginDir, RESTART_BY_EXIT: false });
  const installer = new NpmPluginService(settingsStore as never);
  const installed: GuardedPlugin[] = [];
  const failures: string[] = [];
  for (const plugin of plugins) {
    try {
      const plan = await installer.installPlan(plugin.name, undefined);
      await installer.install(plugin.name, undefined, undefined, undefined, plan.token);
      installed.push(plugin);
    } catch (error) {
      failures.push(`${plugin.label}: install failed: ${errorText(error)}`);
    }
  }
  return { installed, failures };
}

/** Test only: grants the license modules the plugins declare. The rest of the license gate stays as it is. */
async function grantDeclaredLicenses(plugins: GuardedPlugin[]): Promise<void> {
  const { PluginService } = await import('./plugin-system/plugin.service');
  const setSnapshot = PluginService.setLicenseSnapshot;
  const modules = plugins.flatMap((plugin) => plugin.licenseModules);
  PluginService.setLicenseSnapshot = () => setSnapshot.call(PluginService, { valid: true, modules });
}

async function loadFailures(plugins: GuardedPlugin[]): Promise<string[]> {
  const { PluginService } = await import('./plugin-system/plugin.service');
  const loaded = new Map(PluginService.getPluginsWithLoadStatus().map((manifest) => [manifest.name, manifest]));
  return plugins.flatMap((plugin) => {
    const manifest = loaded.get(plugin.name);
    if (!manifest) return [`${plugin.label}: not discovered by the host`];
    if (manifest.status !== 'loaded') return [`${plugin.label}: status ${manifest.status}: ${manifest.error}`];
    return PluginService.isPluginQuarantined(manifest) ? [`${plugin.label}: quarantined`] : [];
  });
}

/** Boots the host with its own `bootstrap()` and reports the plugins it did not load. */
async function bootHost(plugins: GuardedPlugin[]): Promise<string[]> {
  await grantDeclaredLicenses(plugins);
  const { bootstrap } = await import('./main.bootstrap');
  const { app } = await bootstrap();
  try {
    await app.init();
    return await loadFailures(plugins);
  } finally {
    await app.close();
  }
}

/** Installs every plugin and boots the host with those it installed, so that one refusal does not hide another. */
async function verify({ plugins, failures: found }: Selection, channel: 'latest' | 'next'): Promise<string[]> {
  if (plugins.length === 0) return found;
  const workDir = mkdtempSync(join(tmpdir(), 'packed-plugins-host-'));
  try {
    return await withDatabase(async (databaseUrl) => {
      const pluginDir = prepareHostEnvironment(workDir, databaseUrl, channel);
      await answerRegistryFromTarballs(plugins);
      const { installed, failures } = await installAll(plugins, pluginDir);
      return [...found, ...failures, ...(installed.length > 0 ? await bootHost(installed) : [])];
    });
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function main(): Promise<{ failures: string[]; notes: string[] }> {
  const source = guardSource(process.argv.slice(2));
  const selection =
    source.source === 'packed'
      ? await readPackedPlugins()
      : await readPublishedPlugins(source.distTag, source.replaced);
  const channel = source.source === 'npm' && source.distTag !== 'next' ? 'latest' : 'next';
  return { failures: await verify(selection, channel), notes: selection.notes };
}

main().then(
  ({ failures, notes }) => {
    // The host's boot output comes in between; repeat what was checked and skipped at the end.
    const summary = notes.join('\n');
    if (failures.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        `${summary}\nPlugins that a real host does not load:\n${failures.map((line) => `  - ${line}`).join('\n')}`,
      );
      process.exit(1);
    }
    // eslint-disable-next-line no-console
    console.log(`${summary}\nAll checked official plugins install and load in a real host.`.trim());
    process.exit(0);
  },
  (error) => {
    // A usage error needs no stack trace.
    // eslint-disable-next-line no-console
    console.error(errorText(error).includes(USAGE) ? errorText(error) : error);
    process.exit(1);
  },
);
