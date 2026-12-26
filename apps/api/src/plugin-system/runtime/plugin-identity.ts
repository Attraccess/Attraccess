import { createHash } from 'crypto';

/**
 * A plugin's identity. The id keys its encryption key, its readers, its BLE endpoints, its frontend assets and its
 * audit entries. It is derived from the plugin name alone, so it is the same however the plugin is installed (ZIP
 * upload, plugins folder, marketplace or npm) and survives a switch between them.
 *
 * Before ATT-1529 the id was derived from the plugin's folder: the plugin name for a ZIP upload (the same id as now),
 * `npm-<base64url(package name)>` for an npm install, any name for a hand-placed folder. Those older ids are the
 * plugin's legacy ids: the boot migration moves its readers and BLE endpoints from them, and decryption falls back to
 * their keys, so values encrypted before the change stay readable.
 */
function hashId(value: string): string {
  return createHash('sha256').update(value).digest('base64url').slice(0, 21);
}

/** The id of the plugin named `pluginName`, for every install type. */
export function pluginIdOf(pluginName: string): string {
  return hashId(pluginName);
}

/** The id a plugin had before ATT-1529: the hash of its folder name. */
export function folderPluginId(pluginDirectory: string): string {
  return hashId(pluginDirectory);
}

/**
 * The id of a folder that must not pass for the plugin of its name: a second copy of an installed plugin name (a
 * refused 1.x copy next to its 2.0 build), or a plugin whose name cannot be read. It is distinct from
 * every name or folder id, since the copy's folder may carry the plugin's own name.
 */
export function duplicatePluginId(pluginDirectory: string): string {
  return hashId(`duplicate:${pluginDirectory}`);
}

/**
 * Two folders may hold a plugin of the same name (a refused 1.x copy next to its 2.0 build, or a duplicate the
 * activation plan refuses). The id must still name one folder: the first copy that is not refused (else the first
 * copy) keeps the name's id, the other copies get a duplicate id of their folder.
 */
export function withUniqueIds<T extends { id: string; pluginDirectory: string }>(
  manifests: T[],
  refused: ReadonlySet<string>,
): T[] {
  const owners = new Map<string, T>();
  for (const manifest of [...manifests].sort(
    (a, b) => Number(refused.has(a.pluginDirectory)) - Number(refused.has(b.pluginDirectory)),
  )) {
    if (!owners.has(manifest.id)) owners.set(manifest.id, manifest);
  }
  for (const manifest of manifests) {
    if (owners.get(manifest.id) !== manifest) manifest.id = duplicatePluginId(manifest.pluginDirectory);
  }
  return manifests;
}

/** The folder an npm install of `packageName` uses (npm/package-models `pluginDirectory` names it this way too). */
export function npmPluginDirectory(packageName: string): string {
  return `npm-${Buffer.from(packageName).toString('base64url')}`;
}

export interface PluginIdentitySource {
  readonly name: string;
  /** The folder the plugin is installed in, when it is installed. */
  readonly pluginDirectory?: string;
  /** npm package names the plugin is or was installed as, when known. */
  readonly packageNames?: readonly string[];
  /** Legacy ids recorded for the plugin earlier (plugin data records). */
  readonly recordedIds?: readonly string[];
}

/** Another plugin the host knows of (installed, or named by a plugin data record), and the ids that are its own. */
export interface PluginIdentityClaim {
  /** Unchecked: a manifest whose name is not a string claims nothing by name. */
  readonly name: unknown;
  /** Its folder, when it is installed. */
  readonly pluginDirectory?: string;
  /** The legacy ids recorded for it. */
  readonly recordedIds?: readonly string[];
}

/**
 * The ids other plugins hold: their current id, their folder's id and their recorded legacy ids. A legacy id of a
 * plugin never names one of these. A hand-placed folder may carry another plugin's name, and a plugin's package.json
 * may carry another plugin's package name: neither may move that plugin's readers, decrypt its secrets or delete its
 * data.
 */
function idsClaimedByOthers(pluginName: string, others: Iterable<PluginIdentityClaim>): Set<string> {
  const claimed = new Set<string>();
  for (const other of others) {
    if (other.name === pluginName) continue;
    if (typeof other.name === 'string') claimed.add(pluginIdOf(other.name));
    if (other.pluginDirectory) claimed.add(folderPluginId(other.pluginDirectory));
    for (const id of other.recordedIds ?? []) claimed.add(id);
  }
  return claimed;
}

/**
 * The ids the plugin may have had before (not its current id): its current folder's, the npm folders of its name and
 * its known package names, and the ids recorded earlier, less every id that is one of the `others`' own. A bounded
 * set: decryption tries each one at most once.
 */
export function legacyPluginIdsOf(source: PluginIdentitySource, others: Iterable<PluginIdentityClaim> = []): string[] {
  if (typeof source.name !== 'string') return [];
  const current = pluginIdOf(source.name);
  const claimed = idsClaimedByOthers(source.name, others);
  const candidates = [
    ...(source.pluginDirectory ? [folderPluginId(source.pluginDirectory)] : []),
    folderPluginId(npmPluginDirectory(source.name)),
    ...(source.packageNames ?? []).map((name) => folderPluginId(npmPluginDirectory(name))),
    ...(source.recordedIds ?? []),
  ];
  return [...new Set(candidates)].filter(
    (id) => id !== current && !claimed.has(id) && /^[A-Za-z0-9_-]{1,64}$/.test(id),
  );
}

/** Legacy ids per plugin name, loaded at boot from the plugin data records (see plugin-identity-migration). */
const recordedLegacyIds = new Map<string, readonly string[]>();
/** Legacy ids computed per plugin (see {@link memoizedLegacyIds}); they depend on the recorded ids. */
let legacyIdMemo = new WeakMap<object, readonly string[]>();

export function setRecordedLegacyIds(entries: Iterable<readonly [string, readonly string[]]>): void {
  recordedLegacyIds.clear();
  for (const [name, ids] of entries) recordedLegacyIds.set(name, [...ids]);
  legacyIdMemo = new WeakMap();
}

export function recordedLegacyIdsOf(pluginName: string): readonly string[] {
  return recordedLegacyIds.get(pluginName) ?? [];
}

/** Every plugin name with recorded legacy ids, and the ids. */
export function recordedLegacyIdEntries(): ReadonlyMap<string, readonly string[]> {
  return recordedLegacyIds;
}

/**
 * The legacy ids of `plugin` (a discovered manifest), computed once until the recorded ids change. Folders and
 * recorded ids do not change before a restart, and a new discovery gives new manifest objects.
 */
export function memoizedLegacyIds(plugin: object, compute: () => readonly string[]): readonly string[] {
  let ids = legacyIdMemo.get(plugin);
  if (!ids) {
    ids = compute();
    legacyIdMemo.set(plugin, ids);
  }
  return ids;
}
