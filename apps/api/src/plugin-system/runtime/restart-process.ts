import { Logger } from '@nestjs/common';
import { spawn } from 'child_process';

/**
 * Restarts the API: with `restartByExit` the process exits and its supervisor starts it again, otherwise a detached
 * copy is started first. Never returns.
 */
export function restartProcess(restartByExit: boolean, exitCode?: number): never {
  const logger = new Logger('PluginService');
  logger.log('Restarting app');
  if (restartByExit) {
    logger.log('Restarting app by exiting');
    process.exit(exitCode);
  }

  // restart app by starting a new process
  logger.log('Restarting app by starting a new process');
  const subprocess = spawn(process.argv[0], process.argv.slice(1), {
    detached: true,
    stdio: 'inherit',
  });
  subprocess.unref();
  logger.log('New process started, exiting current process');
  process.exit(exitCode);
}
