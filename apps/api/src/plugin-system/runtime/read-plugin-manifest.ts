import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import type { PluginManifest } from './manifest';

/** What a plugin folder's plugin.json says. With `error` it is damaged, and `manifest` only stands in for it. */
export interface PluginManifestReading {
  manifest: PluginManifest;
  error?: Error;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isTextOrMissing = (value: unknown) => value === undefined || value === null || typeof value === 'string';

/** Why the host cannot work with a parsed plugin.json, or undefined when it can. */
function damageOf(manifest: unknown): string | undefined {
  if (!isObject(manifest)) return 'it is not a JSON object';
  for (const field of ['name', 'version']) {
    if (!isTextOrMissing(manifest[field])) return `"${field}" is not a text`;
  }
  const { main } = manifest;
  if (!isObject(main)) return '"main" is missing or not an object';
  for (const part of ['backend', 'frontend']) {
    const entry = main[part];
    if (entry === undefined || entry === null) continue;
    if (!isObject(entry)) return `"main.${part}" is not an object`;
    for (const field of ['directory', 'entryPoint']) {
      if (!isTextOrMissing(entry[field])) return `"main.${part}.${field}" is not a text`;
    }
  }
  return undefined;
}

/**
 * Reads a plugin folder's plugin.json, with the plugin's directories relative to the plugins folder. Null without a
 * plugin.json. Never throws, so the server and the other plugins keep starting when a manifest is damaged: that is
 * returned as an error with a manifest that names the folder and has nothing to load, so an administrator can see
 * and remove the plugin.
 */
export function readPluginManifest(rootFolder: string, pluginFolder: string): PluginManifestReading | null {
  const manifestPath = join(rootFolder, pluginFolder, 'plugin.json');
  if (!existsSync(manifestPath)) return null;

  let manifest: PluginManifest;
  let damage: string | undefined;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    damage = damageOf(manifest);
  } catch (error) {
    damage = (error as Error).message;
  }
  if (damage !== undefined) {
    return {
      manifest: { name: pluginFolder, version: '', main: {}, attraccessVersion: {}, permissions: [] },
      error: new Error(`The plugin.json in the folder ${pluginFolder} is damaged: ${damage}`),
    };
  }

  const { backend, frontend } = manifest.main;
  if (backend?.directory) backend.directory = join(pluginFolder, backend.directory);
  if (frontend?.directory) frontend.directory = join(pluginFolder, frontend.directory);
  // A legacy migrations entry is kept as written: it is refused (SDK 2.0 has none), never resolved or run.
  return { manifest };
}
