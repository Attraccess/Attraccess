import { DynamicModule, INestApplicationContext, Logger, Type } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';

import { attributePluginLifecycleHooks } from './lifecycle-attribution';

/** Which Nest module is which plugin's root, so that a failing lifecycle hook names its plugin. */
export class PluginModuleOwners {
  private static readonly owners = new Map<symbol, string>();

  private static readonly logger = new Logger('PluginModuleOwners');

  /** Adds the marker provider by which {@link attribute} finds the plugin's root module. */
  static mark(pluginDirectory: string, module: DynamicModule | Type<unknown>): DynamicModule {
    const definition = typeof module === 'function' ? { module } : module;
    const marker = Symbol(`plugin-owner:${pluginDirectory}`);
    PluginModuleOwners.owners.set(marker, pluginDirectory);
    return { ...definition, providers: [...(definition.providers ?? []), { provide: marker, useValue: null }] };
  }

  /**
   * Makes a failing plugin lifecycle hook name its plugin. Call before the application initializes, and the returned
   * function once it has. Never throws: without attribution a failure falls back to the stack trace, which is better
   * than not starting at all.
   */
  static attribute(app: Pick<INestApplicationContext, 'get'>): () => void {
    try {
      return attributePluginLifecycleHooks(app.get(ModulesContainer, { strict: false }), PluginModuleOwners.owners);
    } catch (error) {
      PluginModuleOwners.logger.warn(
        `Plugin lifecycle hooks are not attributed; a failing hook is found by its stack trace only: ${
          (error as Error)?.message ?? error
        }`,
      );
      return () => undefined;
    }
  }
}
