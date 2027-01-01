import { randomBytes, randomUUID } from 'crypto';

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';

import { join, sep } from 'path';

import { loadEnv } from '@attraccess/env';
import { valkeyEnvSchema } from '../../config/valkey.config';
import { resolveInstanceName } from '../../resources/usage/sessions/session-change-coordination';
import { LoadedPluginManifest } from '../plugin.manifest';
import { PluginStartupError } from './plugin-startup-error';

import { Logger } from '@nestjs/common';

export const INTERNAL_PLUGIN_DIRECTORIES = new Set([
  '.npm-backups',
  '.plugin-failures.json',
  '.plugin-boot-guard.json',
]);

export const PLUGIN_FAILURES_FILE = '.plugin-failures.json';

export const PLUGIN_BOOT_GUARD_FILE = '.plugin-boot-guard.json';

/**
 * The boot guard of this instance. Several instances (`VALKEY_URL`) can share the plugin directory and start at the
 * same time, for example when a license module is switched; each needs its own file, or it takes the guard of another
 * one for an incomplete start of its own and disables every plugin.
 */
function bootGuardFile(): string {
  const { VALKEY_URL, ATTRACCESS_INSTANCE_NAME } = loadEnv(valkeyEnvSchema);
  if (!VALKEY_URL) return PLUGIN_BOOT_GUARD_FILE;
  const name = resolveInstanceName(ATTRACCESS_INSTANCE_NAME).replace(/[^A-Za-z0-9._-]/g, '_');
  return PLUGIN_BOOT_GUARD_FILE.replace(/json$/, `${name.slice(0, 100)}.json`);
}

/** The startup hooks of a plugin's Nest instances whose failure can be attributed to it. */
export type PluginLifecyclePhase = 'module-init' | 'application-bootstrap';

export const PLUGIN_FAILURE_PHASES = ['import', 'migration', 'module-init', 'application-bootstrap'] as const;

export type PluginFailurePhase = (typeof PLUGIN_FAILURE_PHASES)[number];

/** Everything but the directory and message is optional: files written by earlier versions have neither. */
export type PluginFailure = {
  pluginDirectory: string;
  message: string;
  phase?: PluginFailurePhase;
  /** Set until a completed boot has written the `plugin.startup_failed` audit entry. */
  pendingAudit?: { operationId: string; restartRequested: boolean };
};

const HOOK_NAMES: Record<PluginLifecyclePhase, string> = {
  'module-init': 'onModuleInit',
  'application-bootstrap': 'onApplicationBootstrap',
};

function startupFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!(error instanceof PluginStartupError)) return `Disabled because it failed during startup: ${message}`;
  const location = HOOK_NAMES[error.phase] + (error.className ? ` in ${error.className}` : '');
  return `Disabled because it failed during startup (${location}): ${message}`;
}

/**
 * The boot guard and quarantine of plugins that kept the host from starting. It owns the quarantine state and its
 * files under the plugin directory that PluginService, which exposes these steps, passes to every call.
 */
export class PluginBootGuard {
  private static pluginFailures: Map<string, PluginFailure> = new Map();

  private static readonly logger = new Logger('PluginService');

  private static bootGuardSignalHandlers: Partial<Record<'SIGINT' | 'SIGTERM', () => void>> = {};

  /** Reloads the persisted quarantine from the configured plugin directory. */
  static loadFailures(pluginPath: string): void {
    PluginBootGuard.pluginFailures = new Map(
      PluginBootGuard.readFailures(pluginPath).map((failure) => [failure.pluginDirectory, failure]),
    );
  }

  /**
   * Marks active plugins only while Nest is running their lifecycle hooks. Plugins are discovered only after the
   * previous startup's plugins are quarantined, so discovery reports them as failed with their quarantine message.
   */
  static beginBootGuard(pluginPath: string, discoverPlugins: () => LoadedPluginManifest[]): void {
    PluginBootGuard.removeBootGuardSignalHandlers();
    const previous = PluginBootGuard.readBootGuard(pluginPath);
    if (previous.length > 0) {
      for (const pluginDirectory of previous) {
        if (!PluginBootGuard.pluginFailures.has(pluginDirectory)) {
          PluginBootGuard.pluginFailures.set(pluginDirectory, {
            pluginDirectory,
            message: 'Plugin was disabled after an incomplete startup with no attributable stack frame.',
          });
        }
      }
      PluginBootGuard.writeFailures(pluginPath, [...PluginBootGuard.pluginFailures.values()]);
      PluginBootGuard.logger.error(`Disabled ${previous.length} plugin(s) after an incomplete previous startup.`);
    }

    const active = discoverPlugins()
      .filter((manifest) => !PluginBootGuard.pluginFailures.has(manifest.pluginDirectory))
      .map((manifest) => manifest.pluginDirectory);
    PluginBootGuard.writeBootGuard(pluginPath, active);
    // A dev watcher or operator may stop the process during migrations or app.init().
    // That is an intentional shutdown, not evidence that every plugin crashed.
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      const handler = () => {
        PluginBootGuard.clearBootGuard(pluginPath);
        // Before Nest registers shutdown hooks, removing our listener restores
        // Node's normal signal termination. Once Nest is listening, let it close.
        if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
      };
      PluginBootGuard.bootGuardSignalHandlers[signal] = handler;
      process.once(signal, handler);
    }
  }

  /**
   * Quarantines the plugins that caused the error which stopped the guarded startup: the one an attributed lifecycle
   * hook names, otherwise those the stack trace points into. The boot guard is then cleared, so the next startup
   * disables nothing else. Without a new quarantine the guard stays, which disables every plugin it lists.
   *
   * @returns whether a new quarantine was persisted, so that restarting gets further than this startup did.
   */
  static recordBootFailure(pluginPath: string, error: unknown): boolean {
    const affected = PluginBootGuard.attributeBootFailure(pluginPath, error);
    if (affected.length === 0) {
      if (PluginBootGuard.readBootGuard(pluginPath).length > 0) {
        PluginBootGuard.logger.error(
          'Could not attribute the startup failure to a plugin. Nothing is disabled now; the next start disables ' +
            'every plugin that was active in this one.',
        );
      }
      return false;
    }

    const added = affected.filter((pluginDirectory) => !PluginBootGuard.pluginFailures.has(pluginDirectory));
    if (added.length === 0) {
      const labels = affected.map((pluginDirectory) => PluginBootGuard.pluginLabel(pluginPath, pluginDirectory));
      PluginBootGuard.logger.error(
        `The startup failure points to already disabled plugin(s) ${labels.join(', ')}; not restarting.`,
      );
      return false;
    }

    const message = startupFailureMessage(error);
    const phase = error instanceof PluginStartupError ? error.phase : undefined;
    for (const pluginDirectory of added) {
      PluginBootGuard.pluginFailures.set(pluginDirectory, {
        pluginDirectory,
        message,
        phase,
        pendingAudit: { operationId: randomUUID(), restartRequested: true },
      });
      PluginBootGuard.logger.error(`Plugin ${PluginBootGuard.pluginLabel(pluginPath, pluginDirectory)}: ${message}`);
    }
    try {
      PluginBootGuard.writeFailures(pluginPath, [...PluginBootGuard.pluginFailures.values()]);
    } catch (persistenceError) {
      // A restart would run the same code again, forever.
      PluginBootGuard.logger.error('Failed to persist the quarantine; not restarting.', persistenceError as Error);
      return false;
    }
    try {
      PluginBootGuard.clearBootGuard(pluginPath);
    } catch (guardError) {
      PluginBootGuard.logger.error('Failed to clear the plugin boot guard', guardError as Error);
    }
    return true;
  }

  /** The plugin's name for the log: the directory of an npm installation only encodes it. */
  static pluginLabel(pluginPath: string, pluginDirectory: string): string {
    try {
      const { name } = JSON.parse(readFileSync(join(pluginPath, pluginDirectory, 'plugin.json'), 'utf8'));
      if (typeof name === 'string' && name !== pluginDirectory) return `${name} (directory ${pluginDirectory})`;
    } catch {
      // The directory is all there is to say.
    }
    return pluginDirectory;
  }

  /**
   * The plugin an attributed hook names, otherwise the one whose code is the innermost stack frame in a plugin. Only
   * frame lines count: the message may quote a path (a missing file of another plugin), and a plugin that called into
   * its dependency is not the one that failed.
   */
  private static attributeBootFailure(pluginPath: string, error: unknown): string[] {
    if (error instanceof PluginStartupError) return [error.pluginDirectory];
    const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : '';
    const guarded = PluginBootGuard.readBootGuard(pluginPath);
    for (const frame of stack.split('\n').filter((line) => /^\s+at\s/.test(line))) {
      const owner = guarded.find((pluginDirectory) => frame.includes(join(pluginPath, pluginDirectory) + sep));
      if (owner) return [owner];
    }
    return [];
  }

  static clearBootGuard(pluginPath: string): void {
    PluginBootGuard.removeBootGuardSignalHandlers();
    const path = join(pluginPath, bootGuardFile());
    if (existsSync(path)) rmSync(path, { force: true });
  }

  static removeBootGuardSignalHandlers(): void {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      const handler = PluginBootGuard.bootGuardSignalHandlers[signal];
      if (handler) process.removeListener(signal, handler);
    }
    PluginBootGuard.bootGuardSignalHandlers = {};
  }

  /** With a `phase` the quarantine is a boot failure, which the next completed boot records in the audit log. */
  static quarantinePluginDirectory(
    pluginPath: string,
    pluginDirectory: string,
    error: Error,
    phase?: PluginFailurePhase,
  ): void {
    PluginBootGuard.pluginFailures.set(pluginDirectory, {
      pluginDirectory,
      message: error.message,
      ...(phase ? { phase, pendingAudit: { operationId: randomUUID(), restartRequested: false } } : {}),
    });
    PluginBootGuard.writeFailures(pluginPath, [...PluginBootGuard.pluginFailures.values()]);
  }

  /** The quarantines whose audit entry is still to be written. */
  static pendingFailureAudits(): PluginFailure[] {
    return [...PluginBootGuard.pluginFailures.values()].filter((failure) => failure.pendingAudit);
  }

  /** Drops the audit marker, unless the plugin has been quarantined again in the meantime. */
  static completeFailureAudit(pluginPath: string, pluginDirectory: string, operationId: string): void {
    const failure = PluginBootGuard.pluginFailures.get(pluginDirectory);
    if (failure?.pendingAudit?.operationId !== operationId) return;
    const completed = { ...failure };
    delete completed.pendingAudit;
    PluginBootGuard.pluginFailures.set(pluginDirectory, completed);
    try {
      PluginBootGuard.writeFailures(pluginPath, [...PluginBootGuard.pluginFailures.values()]);
    } catch (error) {
      PluginBootGuard.pluginFailures.set(pluginDirectory, failure);
      throw error;
    }
  }

  static isQuarantined(pluginDirectory: string): boolean {
    return PluginBootGuard.pluginFailures.has(pluginDirectory);
  }

  static pluginQuarantineError(pluginDirectory: string): string | undefined {
    return PluginBootGuard.pluginFailures.get(pluginDirectory)?.message;
  }

  static clearPluginQuarantine(pluginPath: string, pluginDirectory: string): void {
    const failure = PluginBootGuard.pluginFailures.get(pluginDirectory);
    if (!failure) return;

    PluginBootGuard.pluginFailures.delete(pluginDirectory);
    try {
      PluginBootGuard.writeFailures(pluginPath, [...PluginBootGuard.pluginFailures.values()]);
    } catch (error) {
      PluginBootGuard.pluginFailures.set(pluginDirectory, failure);
      throw error;
    }
  }

  private static readFailures(pluginPath: string): PluginFailure[] {
    return PluginBootGuard.readJsonFile<PluginFailure[]>(pluginPath, PLUGIN_FAILURES_FILE, []);
  }

  private static writeFailures(pluginPath: string, failures: PluginFailure[]): void {
    PluginBootGuard.writeJsonFile(pluginPath, PLUGIN_FAILURES_FILE, failures);
  }

  private static readBootGuard(pluginPath: string): string[] {
    return PluginBootGuard.readJsonFile<string[]>(pluginPath, bootGuardFile(), []);
  }

  private static writeBootGuard(pluginPath: string, pluginDirectories: string[]): void {
    PluginBootGuard.writeJsonFile(pluginPath, bootGuardFile(), pluginDirectories);
  }

  private static readJsonFile<T>(pluginPath: string, name: string, fallback: T): T {
    try {
      const value: unknown = JSON.parse(readFileSync(join(pluginPath, name), 'utf8'));
      return Array.isArray(fallback) && !Array.isArray(value) ? fallback : (value as T);
    } catch {
      return fallback;
    }
  }

  private static writeJsonFile(pluginPath: string, name: string, value: unknown): void {
    mkdirSync(pluginPath, { recursive: true });
    const path = join(pluginPath, name);
    const temporary = `${path}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(value));
      renameSync(temporary, path);
    } catch (error) {
      rmSync(temporary, { force: true });
      throw error;
    }
  }
}
