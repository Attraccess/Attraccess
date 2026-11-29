import type { PluginLifecyclePhase } from './boot-guard';

/**
 * A failure of a plugin's lifecycle hook, attributed to the plugin that owns the instance. The stack stays the
 * original one, so the log still shows where it was thrown (which may be host code the plugin awaited).
 */
export class PluginStartupError extends Error {
  constructor(
    readonly pluginDirectory: string,
    readonly phase: PluginLifecyclePhase,
    readonly className: string | undefined,
    readonly cause: unknown,
  ) {
    const { message, stack } = describe(cause);
    super(message);
    this.name = 'PluginStartupError';
    if (stack !== undefined) this.stack = stack;
  }
}

/**
 * Read by shape: an error created in another realm is no `instanceof Error`. A plugin may reject with anything, even
 * an object that cannot be turned into a string, and this must not throw instead of naming the plugin.
 */
function describe(cause: unknown): { message: string; stack?: string } {
  const read = <T>(get: () => T): T | undefined => {
    try {
      return get();
    } catch {
      return undefined;
    }
  };
  const message = read(() => (cause as Partial<Error> | null | undefined)?.message);
  const stack = read(() => (cause as Partial<Error> | null | undefined)?.stack);
  return {
    message:
      typeof message === 'string'
        ? message
        : (read(() => String(cause)) ?? 'The plugin failed with a value that cannot be shown.'),
    stack: typeof stack === 'string' ? stack : undefined,
  };
}
