import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Logger } from '@nestjs/common';

import type { LoadedPluginManifest } from '../plugin.manifest';
import { PLUGIN_BOOT_GUARD_FILE, PLUGIN_FAILURES_FILE, PluginBootGuard } from './boot-guard';
import { PluginStartupError } from './plugin-startup-error';

describe('PluginBootGuard boot failures', () => {
  let root: string;

  const startBoot = (directories = ['broken', 'healthy']) => {
    PluginBootGuard.loadFailures(root);
    PluginBootGuard.beginBootGuard(root, () =>
      directories.map((pluginDirectory) => ({ pluginDirectory }) as LoadedPluginManifest),
    );
  };
  const failures = () => JSON.parse(readFileSync(join(root, PLUGIN_FAILURES_FILE), 'utf8'));
  const guardExists = () => existsSync(join(root, PLUGIN_BOOT_GUARD_FILE));
  const hookError = (directory = 'broken', className: string | undefined = 'WagoRuntimeService') =>
    new PluginStartupError(directory, 'module-init', className, new Error('assets missing'));

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'plugin-boot-guard-'));
  });
  afterEach(() => {
    PluginBootGuard.removeBootGuardSignalHandlers();
    jest.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  describe('with several instances sharing the plugin directory', () => {
    const environment = { ...process.env };
    const startInstance = (name: string) => {
      process.env.ATTRACCESS_INSTANCE_NAME = name;
      startBoot();
    };

    beforeEach(() => {
      process.env.VALKEY_URL = 'redis://valkey:6379';
    });
    afterEach(() => {
      process.env = { ...environment };
    });

    it('does not take the running start of another instance for an incomplete one of its own', () => {
      startInstance('node-1');
      startInstance('node-2');

      expect(PluginBootGuard.isQuarantined('healthy')).toBe(false);
    });

    it('still disables the plugins after an incomplete start of the same instance', () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      startInstance('node-1');
      startInstance('node-1');

      expect(PluginBootGuard.isQuarantined('healthy')).toBe(true);
    });

    it('releases only its own guard', () => {
      startInstance('node-1');
      startInstance('node-2');
      PluginBootGuard.clearBootGuard(root);

      expect(existsSync(join(root, '.plugin-boot-guard.node-1.json'))).toBe(true);
      expect(existsSync(join(root, '.plugin-boot-guard.node-2.json'))).toBe(false);
    });
  });

  it('quarantines only the attributed plugin, clears the guard and asks for a restart', () => {
    startBoot();

    expect(PluginBootGuard.recordBootFailure(root, hookError())).toBe(true);

    expect(failures()).toEqual([
      {
        pluginDirectory: 'broken',
        message: 'Disabled because it failed during startup (onModuleInit in WagoRuntimeService): assets missing',
        phase: 'module-init',
        pendingAudit: { operationId: expect.stringMatching(/^[0-9a-f-]{36}$/), restartRequested: true },
      },
    ]);
    expect(guardExists()).toBe(false);

    startBoot();
    expect(PluginBootGuard.isQuarantined('broken')).toBe(true);
    expect(PluginBootGuard.isQuarantined('healthy')).toBe(false);
  });

  it.each([
    ['{"name":"attraccess-plugin-wago"}', 'attraccess-plugin-wago (directory npm-abc)'],
    ['not json', 'npm-abc'],
  ])('names the plugin in the log although its directory only encodes the name (%s)', (manifest, label) => {
    mkdirSync(join(root, 'npm-abc'));
    writeFileSync(join(root, 'npm-abc', 'plugin.json'), manifest);
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    startBoot(['npm-abc']);

    PluginBootGuard.recordBootFailure(root, hookError('npm-abc'));

    expect(log).toHaveBeenCalledWith(expect.stringContaining(`Plugin ${label}: Disabled because`));
  });

  it('leaves out the class name when there is none', () => {
    startBoot();
    PluginBootGuard.recordBootFailure(
      root,
      new PluginStartupError('broken', 'application-bootstrap', undefined, 'no broker'),
    );

    expect(PluginBootGuard.pluginQuarantineError('broken')).toBe(
      'Disabled because it failed during startup (onApplicationBootstrap): no broker',
    );
  });

  it('falls back to the stack trace, without a phase', () => {
    startBoot(['broken', 'broken-too']);
    const error = new Error('constructor failed');
    error.stack = `Error: constructor failed\n    at new Service (${join(root, 'broken-too', 'dist', 'index.js')}:1:1)`;

    expect(PluginBootGuard.recordBootFailure(root, error)).toBe(true);

    expect(failures()).toEqual([
      expect.objectContaining({
        pluginDirectory: 'broken-too',
        message: 'Disabled because it failed during startup: constructor failed',
      }),
    ]);
    expect(failures()[0]).not.toHaveProperty('phase');
  });

  it('takes the innermost plugin frame of the stack, not a path quoted in the message', () => {
    startBoot(['dependant', 'dependency', 'named']);
    const error = new Error(`ENOENT: no such file '${join(root, 'named', 'plugin.json')}'`);
    error.stack = [
      `Error: ENOENT: no such file '${join(root, 'named', 'plugin.json')}'`,
      '    at readFileSync (node:fs:1:1)',
      `    at Dependency.read (${join(root, 'dependency', 'dist', 'index.js')}:1:1)`,
      `    at new Dependant (${join(root, 'dependant', 'dist', 'index.js')}:1:1)`,
    ].join('\n');

    expect(PluginBootGuard.recordBootFailure(root, error)).toBe(true);

    expect(failures().map((failure: { pluginDirectory: string }) => failure.pluginDirectory)).toEqual(['dependency']);
  });

  it('attributes nothing to a plugin only quoted in the message', () => {
    startBoot(['named']);
    const error = new Error('host failed');
    error.stack = `Error: cannot read ${join(root, 'named', 'plugin.json')}\n    at Host.start (/app/main.js:1:1)`;

    expect(PluginBootGuard.recordBootFailure(root, error)).toBe(false);
    expect(guardExists()).toBe(true);
  });

  it('keeps the guard for a failure nobody caused, so the next start disables every active plugin', () => {
    startBoot();

    expect(PluginBootGuard.recordBootFailure(root, new Error('database down'))).toBe(false);

    expect(guardExists()).toBe(true);
    startBoot();
    expect(PluginBootGuard.isQuarantined('broken')).toBe(true);
    expect(PluginBootGuard.isQuarantined('healthy')).toBe(true);
    // The fallback is no startup failure of a known plugin and is not audited.
    expect(PluginBootGuard.pendingFailureAudits()).toEqual([]);
  });

  it('asks for no restart when only already quarantined plugins are named', () => {
    startBoot();
    PluginBootGuard.quarantinePluginDirectory(root, 'broken', new Error('failed to load'), 'import');

    expect(PluginBootGuard.recordBootFailure(root, hookError())).toBe(false);

    expect(guardExists()).toBe(true);
    expect(PluginBootGuard.pluginQuarantineError('broken')).toBe('failed to load');
  });

  it('asks for no restart when the quarantine cannot be persisted', () => {
    startBoot();
    // A directory in place of the file makes the atomic rename fail.
    mkdirSync(join(root, PLUGIN_FAILURES_FILE, 'occupied'), { recursive: true });

    expect(PluginBootGuard.recordBootFailure(root, hookError())).toBe(false);
    expect(guardExists()).toBe(true);
  });

  it('loads failure files without a phase or audit marker', () => {
    writeFileSync(join(root, PLUGIN_FAILURES_FILE), JSON.stringify([{ pluginDirectory: 'broken', message: 'old' }]));

    startBoot();

    expect(PluginBootGuard.pluginQuarantineError('broken')).toBe('old');
    expect(PluginBootGuard.pendingFailureAudits()).toEqual([]);
    expect(PluginBootGuard.recordBootFailure(root, hookError())).toBe(false);
  });

  it('marks only quarantines with a phase for the audit log, until completed with the same operation', () => {
    startBoot();
    PluginBootGuard.quarantinePluginDirectory(root, 'healthy', new Error('restored'));
    PluginBootGuard.quarantinePluginDirectory(root, 'broken', new Error('schema failed'), 'migration');

    const [pending] = PluginBootGuard.pendingFailureAudits();
    expect(PluginBootGuard.pendingFailureAudits()).toHaveLength(1);
    expect(pending).toMatchObject({
      pluginDirectory: 'broken',
      phase: 'migration',
      pendingAudit: { restartRequested: false },
    });

    PluginBootGuard.completeFailureAudit(root, 'broken', 'another-operation');
    expect(PluginBootGuard.pendingFailureAudits()).toHaveLength(1);
    PluginBootGuard.completeFailureAudit(root, 'broken', pending.pendingAudit.operationId);

    PluginBootGuard.loadFailures(root);
    expect(PluginBootGuard.pendingFailureAudits()).toEqual([]);
    expect(PluginBootGuard.pluginQuarantineError('broken')).toBe('schema failed');
  });
});
