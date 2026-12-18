import { IDLE_MESSAGE, idlesWithoutToken, loadConfig } from './config';
import { createLogger } from './logger';
import { isOperational, startupFailure } from './startup-failure';

// A supervisor that closes our stdout must not crash the sidecar with EPIPE; the log lines are simply lost.
process.stdout.on('error', () => undefined);
let logger = createLogger();

function fatal(message: string, error?: unknown): never {
  process.stderr.write(`matter-sidecar: ${message}\n`);
  if (error instanceof Error && !isOperational(error)) process.stderr.write(`${error.stack ?? error.message}\n`);
  process.exit(1);
}

/**
 * No token in a container that ships the sidecar by default: say so once and wait for the stop signal, so the container
 * neither crash-loops nor opens any port (see `idlesWithoutToken`).
 */
function idle(): void {
  logger('warn', IDLE_MESSAGE);
  const keepAlive = setInterval(() => undefined, 2 ** 31 - 1);
  const onSignal = () => {
    clearInterval(keepAlive);
    process.exit(0);
  };
  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);
}

async function main(): Promise<void> {
  if (idlesWithoutToken()) return idle();
  const config = loadConfig();
  // From here on the configured tokens are masked in every log line, as a safety net.
  logger = createLogger(undefined, config.authTokens);
  // Loaded only here, so an idle sidecar never loads matter.js (about 100 MB of memory it would not use).
  const { createSidecar } = await import('./sidecar.js');
  const sidecar = createSidecar({ config, logger });
  let signalled = false;
  const onSignal = (signal: NodeJS.Signals) => {
    if (signalled) return logger('info', 'already shutting down', { signal });
    signalled = true;
    logger('info', 'shutting down', { signal });
    // Bounded exit even if something refuses to close.
    setTimeout(() => process.exit(1), config.shutdownGraceMs + 1_000).unref();
    sidecar.stop().then(
      () => process.exit(0),
      (error: unknown) => fatal('shutdown failed', error),
    );
  };
  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);
  try {
    await sidecar.start();
  } catch (error) {
    // A stop signal makes a pending start bail out; that is a normal stop, and onSignal owns the exit.
    if (signalled) return;
    throw error;
  }
}

main().catch((error) => fatal(startupFailure(error), error));
