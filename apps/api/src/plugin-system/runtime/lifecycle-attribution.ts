import { Logger } from '@nestjs/common';
import type { ModulesContainer } from '@nestjs/core';

import type { PluginLifecyclePhase } from './boot-guard';
import { PluginStartupError } from './plugin-startup-error';

type NestModule = ReturnType<ModulesContainer['getById']>;
type Wrapper = NestModule['providers'] extends Map<unknown, infer W> ? W : never;

const HOOKS: ReadonlyArray<[hook: string, phase: PluginLifecyclePhase]> = [
  ['onModuleInit', 'module-init'],
  ['onApplicationBootstrap', 'application-bootstrap'],
];

/**
 * Wraps the startup hooks of every instance a plugin's Nest modules contribute, so a throw or rejection carries the
 * owning plugin whatever its stack says. Call between NestFactory.create() and app.init(), and the returned function
 * once app.init() has finished: it puts the original hooks back, so later calls by a plugin get its own errors.
 *
 * `owners` maps the marker provider token of each plugin's root module to its plugin directory. A plugin owns its
 * root module and what that imports, except global modules, modules the host reaches without going through a plugin,
 * and other plugins' root modules. A module or instance that several plugins (or the host) share is nobody's:
 * quarantining a guessed plugin could disable a healthy one.
 */
export function attributePluginLifecycleHooks(
  container: ModulesContainer,
  owners: ReadonlyMap<symbol, string>,
): () => void {
  const modules = [...container.values()];
  const roots = new Map<NestModule, string>();
  for (const module of modules) {
    for (const [token, directory] of owners) if (module.providers.has(token)) roots.set(module, directory);
  }
  if (roots.size === 0) return () => undefined;

  // Nest's own order: its internal core module first, then the application's root module. If that ever changes,
  // guessing could blame a plugin for a host module: attribute nothing, the stack trace still applies.
  const hostRoot = modules[1];
  if (!hostRoot || roots.has(hostRoot)) throw new Error('the application root module was not found');
  const hostModules = reachable(hostRoot, (module) => !roots.has(module));

  const moduleOwners = new Map<NestModule, Set<string>>();
  for (const [root, directory] of roots) {
    const contributed = reachable(root, (module) => !module.isGlobal && !roots.has(module) && !hostModules.has(module));
    for (const module of contributed) {
      moduleOwners.set(module, (moduleOwners.get(module) ?? new Set()).add(directory));
    }
  }

  // Instances are collected from every module first: a plugin provider may hand out a host object (useFactory,
  // useValue), whose hooks must stay the host's.
  const instances = new Map<object, Set<string | null>>();
  for (const module of modules) {
    const owning = moduleOwners.get(module);
    const owner = owning?.size === 1 ? [...owning][0] : null;
    for (const instance of instancesOf(module)) {
      instances.set(instance, (instances.get(instance) ?? new Set()).add(owner));
    }
  }
  const restorers: Array<() => void> = [];
  for (const [instance, owning] of instances) {
    const [owner] = owning;
    if (owning.size === 1 && owner !== null) restorers.push(...wrapHooks(instance, owner));
  }
  return () => {
    for (const restore of restorers.splice(0)) restore();
  };
}

/** `start` and every module it imports, directly or not, through modules that pass `include`. */
function reachable(start: NestModule, include: (module: NestModule) => boolean): Set<NestModule> {
  const found = new Set<NestModule>([start]);
  // A Set iterates the entries added while iterating, which makes this the queue of the walk.
  for (const module of found) {
    for (const imported of module.imports) if (include(imported)) found.add(imported);
  }
  return found;
}

/** The instances whose lifecycle hooks Nest calls for a module. */
function instancesOf(module: NestModule): object[] {
  const wrappers: Wrapper[] = [module.providers, module.controllers, module.injectables, module.middlewares].flatMap(
    (collection: Map<unknown, Wrapper>) => [...collection.values()],
  );
  return wrappers
    .filter((wrapper) => !wrapper.isAlias)
    .flatMap((wrapper) =>
      wrapper.isTransient ? wrapper.getStaticTransientInstances().map((entry) => entry?.instance) : [wrapper.instance],
    )
    .filter((instance): instance is object => typeof instance === 'object' && instance !== null);
}

function wrapHooks(instance: object, pluginDirectory: string): Array<() => void> {
  const restorers: Array<() => void> = [];
  for (const [hook, phase] of HOOKS) {
    try {
      const restore = wrapHook(instance, hook, phase, pluginDirectory);
      if (restore) restorers.push(restore);
    } catch (error) {
      // A frozen instance or a throwing getter keeps its hook; a failure there falls back to the stack trace.
      new Logger('PluginLifecycleAttribution').warn(
        `Cannot attribute ${hook} of a plugin instance: ${(error as Error)?.message ?? error}`,
      );
    }
  }
  return restorers;
}

/** Wraps one hook; returns what puts the original back. */
function wrapHook(
  instance: object,
  hook: string,
  phase: PluginLifecyclePhase,
  pluginDirectory: string,
): (() => void) | undefined {
  const original = (instance as Record<string, unknown>)[hook];
  if (typeof original !== 'function') return undefined;
  const constructorName = instance.constructor?.name;
  const className = constructorName && constructorName !== 'Object' ? constructorName : undefined;
  const attributed = (error: unknown) =>
    error instanceof PluginStartupError ? error : new PluginStartupError(pluginDirectory, phase, className, error);
  const own = Object.getOwnPropertyDescriptor(instance, hook);
  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    try {
      const result = original.apply(this, args);
      if (typeof (result as PromiseLike<unknown> | undefined)?.then !== 'function') return result;
      return (result as PromiseLike<unknown>).then(undefined, (error: unknown) => {
        throw attributed(error);
      });
    } catch (error) {
      throw attributed(error);
    }
  };
  Object.defineProperty(instance, hook, { value: wrapped, configurable: true, writable: true });
  return () => {
    try {
      if ((instance as Record<string, unknown>)[hook] !== wrapped) return;
      if (own) Object.defineProperty(instance, hook, own);
      else delete (instance as Record<string, unknown>)[hook];
    } catch {
      // A plugin froze its instance meanwhile: the wrapper stays, which only changes the type of a later error.
    }
  };
}
