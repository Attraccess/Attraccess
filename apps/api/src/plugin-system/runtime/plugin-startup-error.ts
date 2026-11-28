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
    // Read by shape: an error created in another realm is no `instanceof Error`.
    const { message, stack } = (cause ?? {}) as Partial<Error>;
    super(typeof message === 'string' ? message : String(cause));
    this.name = 'PluginStartupError';
    if (typeof stack === 'string') this.stack = stack;
  }
}
