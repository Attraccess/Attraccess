import 'reflect-metadata';
import { Controller, DynamicModule, Global, Injectable, Provider, Type } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';

import { attributePluginLifecycleHooks } from './lifecycle-attribution';
import { PluginStartupError } from './plugin-startup-error';

type Hook = 'onModuleInit' | 'onApplicationBootstrap';

const PHASES: Record<Hook, string> = {
  onModuleInit: 'module-init',
  onApplicationBootstrap: 'application-bootstrap',
};

/** An error thrown by host code a plugin awaited: nothing in its stack names the plugin. */
function hostError(): Error {
  const error = new Error('No MQTT server with id 1');
  error.stack = 'Error: No MQTT server with id 1\n    at PluginMqttService.subscribe (/app/main.js:1:1)';
  return error;
}

function failing(hook: Hook, mode: 'throws' | 'rejects'): Type<unknown> {
  class FailingService {}
  Object.defineProperty(FailingService.prototype, hook, {
    value: function () {
      if (mode === 'throws') throw hostError();
      return new Promise((_, reject) => setImmediate(() => reject(hostError())));
    },
    writable: true,
    configurable: true,
  });
  Injectable()(FailingService);
  return FailingService;
}

function moduleOf(metadata: Omit<DynamicModule, 'module'> = {}, name = 'FixtureModule'): DynamicModule {
  const type = { [name]: class {} }[name];
  return { module: type, ...metadata };
}

/** Puts the hooks of the last boot() back, as main.ts does after app.init(). */
let restoreHooks: () => void = () => undefined;

/** Boots a host with the given plugins, whose root modules carry the owner marker like PluginModule adds it. */
async function boot(plugins: Record<string, DynamicModule>, hostImports: DynamicModule[] = []) {
  const owners = new Map<symbol, string>();
  const roots = Object.entries(plugins).map(([directory, module]) => {
    const marker = Symbol(directory);
    owners.set(marker, directory);
    // In place: dependants import the same object.
    module.providers = [...(module.providers ?? []), { provide: marker, useValue: null }];
    return module;
  });
  const app = await Test.createTestingModule({ imports: [...hostImports, ...roots] }).compile();
  restoreHooks = attributePluginLifecycleHooks(app.get(ModulesContainer, { strict: false }), owners);
  return app;
}

async function failureOf(app: { init(): Promise<unknown> }): Promise<unknown> {
  return app.init().then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('attributePluginLifecycleHooks', () => {
  const cases = (['onModuleInit', 'onApplicationBootstrap'] as const).flatMap((hook) =>
    (['throws', 'rejects'] as const).flatMap((mode) =>
      (['provider', 'controller', 'imported module provider', 'module class'] as const).map(
        (place) => [hook, mode, place] as const,
      ),
    ),
  );

  it.each(cases)('attributes %s that %s on a plugin %s', async (hook, mode, place) => {
    const Failing = failing(hook, mode);
    if (place === 'controller') Controller('fixture')(Failing);
    const plugin: DynamicModule =
      place === 'module class'
        ? { module: Failing }
        : place === 'controller'
          ? moduleOf({ controllers: [Failing] })
          : place === 'provider'
            ? moduleOf({ providers: [Failing] })
            : moduleOf({ imports: [moduleOf({ imports: [moduleOf({ providers: [Failing] })] })] });
    const app = await boot({ broken: plugin, healthy: moduleOf({}, 'HealthyModule') });

    const error = await failureOf(app);

    expect(error).toBeInstanceOf(PluginStartupError);
    expect(error).toMatchObject({
      pluginDirectory: 'broken',
      phase: PHASES[hook],
      className: 'FailingService',
      message: 'No MQTT server with id 1',
      stack: expect.stringContaining('PluginMqttService.subscribe'),
    });
  });

  it('keeps `this`, synchronous results and the order of healthy hooks', async () => {
    const calls: string[] = [];
    class Healthy {
      name = 'healthy';
      onModuleInit() {
        calls.push(`init ${this.name}`);
      }
      async onApplicationBootstrap() {
        calls.push(`bootstrap ${this.name}`);
      }
    }
    const app = await boot({ healthy: moduleOf({ providers: [Healthy] }) });

    expect(app.get(Healthy, { strict: false }).onModuleInit()).toBeUndefined();
    await app.init();

    expect(calls).toEqual(['init healthy', 'init healthy', 'bootstrap healthy']);
    await app.close();
  });

  it('puts the original hooks back once the application has initialized', async () => {
    class OwnHook {
      onModuleInit = () => undefined;
      readonly ownHook = this.onModuleInit;
    }
    const Failing = failing('onApplicationBootstrap', 'throws');
    const app = await boot({ plugin: moduleOf({ providers: [OwnHook, Failing] }) });
    const own = app.get(OwnHook, { strict: false });
    expect(own.onModuleInit).not.toBe(own.ownHook);

    expect(await failureOf(app)).toBeInstanceOf(PluginStartupError);
    restoreHooks();

    // A later call by the plugin itself gets its own error, with its own type and fields.
    const instance = app.get(Failing, { strict: false }) as { onApplicationBootstrap(): void };
    expect(Object.hasOwn(instance, 'onApplicationBootstrap')).toBe(false);
    expect(() => instance.onApplicationBootstrap()).toThrow(expect.not.objectContaining({ pluginDirectory: 'plugin' }));
    expect(own.onModuleInit).toBe(own.ownHook);
  });

  it('keeps attributing until then, also when Nest calls the same instance twice', async () => {
    let calls = 0;
    class Twice {
      onModuleInit() {
        if (++calls === 2) throw hostError();
      }
    }
    Injectable()(Twice);
    // Nest calls a hook once per module, so the instance is provided by two modules of the plugin.
    const inner = moduleOf({ providers: [Twice], exports: [Twice] }, 'InnerModule');
    const plugin = moduleOf({
      imports: [inner],
      providers: [{ provide: 'twice-again', useFactory: (twice: Twice) => twice, inject: [Twice] }],
    });

    expect(await failureOf(await boot({ broken: plugin }))).toMatchObject({ pluginDirectory: 'broken' });
    expect(calls).toBe(2);
  });

  it('leaves the wrapper of an instance the plugin froze meanwhile', async () => {
    class Freezing {
      onModuleInit() {
        Object.freeze(this);
      }
    }
    const app = await boot({ plugin: moduleOf({ providers: [Freezing] }) });

    await app.init();

    expect(() => restoreHooks()).not.toThrow();
    await app.close();
  });

  it('names the plugin even when it rejects with a value that cannot be turned into a string', async () => {
    const provider: Provider = {
      provide: 'odd',
      useFactory: () => ({ onApplicationBootstrap: () => Promise.reject(Object.create(null)) }),
    };

    const error = await failureOf(await boot({ broken: moduleOf({ providers: [provider] }) }));

    expect(error).toMatchObject({
      pluginDirectory: 'broken',
      phase: 'application-bootstrap',
      message: 'The plugin failed with a value that cannot be shown.',
    });
  });

  it.each([
    ['missing', false],
    ['a plugin root', true],
  ])('refuses to guess when the module where Nest puts the application root is %s', (_case, pluginFirst) => {
    const marker = Symbol('broken');
    const container = new ModulesContainer();
    const fake = (providers: Map<unknown, unknown>) => ({ providers, imports: new Set() }) as never;
    if (pluginFirst) container.set('core', fake(new Map()));
    container.set('plugin-root', fake(new Map([[marker, {}]])));

    expect(() => attributePluginLifecycleHooks(container, new Map([[marker, 'broken']]))).toThrow(
      'the application root module was not found',
    );
  });

  it('names no class for a plain object a factory returned', async () => {
    const provider: Provider = {
      provide: 'cleanup',
      useFactory: () => ({
        onModuleInit: () => {
          throw hostError();
        },
      }),
    };
    const error = await failureOf(await boot({ broken: moduleOf({ providers: [provider] }) }));

    expect(error).toMatchObject({ pluginDirectory: 'broken', className: undefined });
  });

  it('leaves a host module that a plugin imports to the host', async () => {
    const hostModule = moduleOf({ providers: [failing('onModuleInit', 'throws')] }, 'SharedHostModule');
    const app = await boot({ innocent: moduleOf({ imports: [hostModule] }) }, [hostModule]);

    const error = await failureOf(app);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PluginStartupError);
  });

  it('leaves a global module to nobody, even when only a plugin imports it', async () => {
    class GlobalModule {}
    Global()(GlobalModule);
    const global = { module: GlobalModule, providers: [failing('onModuleInit', 'throws')] };

    const error = await failureOf(await boot({ innocent: moduleOf({ imports: [global] }) }));

    expect(error).not.toBeInstanceOf(PluginStartupError);
  });

  it('leaves a module that two plugins share to nobody', async () => {
    const shared = moduleOf({ providers: [failing('onModuleInit', 'rejects')] }, 'SharedLibraryModule');

    const app = await boot({ one: moduleOf({ imports: [shared] }), two: moduleOf({ imports: [shared] }) });

    const error = await failureOf(app);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PluginStartupError);
  });

  it('never wraps a host instance that a plugin provider hands out', async () => {
    const HostService = failing('onModuleInit', 'throws');
    const hostModule = moduleOf({ providers: [HostService], exports: [HostService] }, 'HostModule');
    const plugin = moduleOf({
      imports: [hostModule],
      providers: [{ provide: 'host-alias', useFactory: (host: unknown) => host, inject: [HostService] }],
    });

    const error = await failureOf(await boot({ innocent: plugin }, [hostModule]));

    expect(error).not.toBeInstanceOf(PluginStartupError);
  });

  it.each(['its root module', 'a module it imports'])(
    'keeps %s attributed to a dependency whose module a dependant imports',
    async (place) => {
      const Failing = failing('onModuleInit', 'throws');
      const dependency =
        place === 'its root module'
          ? moduleOf({ providers: [Failing] }, 'DependencyModule')
          : moduleOf({ imports: [moduleOf({ providers: [Failing] })] }, 'DependencyModule');
      // The dependant comes first and imports the dependency's root, as PluginModule wires required dependencies.
      const dependant = moduleOf({ imports: [dependency] }, 'DependantModule');

      const error = await failureOf(await boot({ dependant, dependency }));

      expect(error).toMatchObject({ pluginDirectory: 'dependency' });
    },
  );
});
