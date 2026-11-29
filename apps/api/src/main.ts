import { Logger } from '@nestjs/common';
import { flushBootstrapLogs, shutdownProcessLogging } from './logging/process-logging';

async function main() {
  // Attach before importing bootstrap dependencies: database/module diagnostics
  // can run at import time, before the .env-backed logger is available.
  Logger.attachBuffer();
  const logger = new Logger('Bootstrap');
  let pluginService: typeof import('./plugin-system/plugin.service').PluginService | undefined;
  try {
    const { PluginService } = await import('./plugin-system/plugin.service');
    pluginService = PluginService;
    const { bootstrap, startListening } = await import('./main.bootstrap');
    const { app, port, globalPrefix, nodeEnv, shouldGuardPluginLifecycle, restoreLifecycleHooks } = await bootstrap();
    app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
    // Plugin lifecycle hooks run during initialization, before socket binding.
    await app.init();
    restoreLifecycleHooks?.();
    if (shouldGuardPluginLifecycle) PluginService.clearBootGuard();
    await startListening(app, port, globalPrefix, nodeEnv);
  } catch (error) {
    flushBootstrapLogs();
    logger.error('Failed to bootstrap application', error.stack);
    // A newly disabled plugin: restart, so the API comes up without it.
    const restart = pluginService?.recordBootFailure(error) ?? false;
    // Logged here: the logging is closed by the time the restart runs.
    if (restart) {
      const how = pluginService.restartsByExit() ? 'by exiting' : 'by starting a new process';
      logger.error(`Restarting without the plugin(s) disabled above, ${how}.`);
    }
    await shutdownProcessLogging();
    if (restart) pluginService.restartProcess(1);
    process.exit(1);
  }
}

main();
