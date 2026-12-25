import { IDLE_MESSAGE, idlesWithoutToken, loadConfig } from './config';
import { createSidecar } from './server';

// A supervisor that closes our stdout must not crash the sidecar with EPIPE.
process.stdout.on('error', () => undefined);
const log = (message: string) => process.stdout.write(`slicer-sidecar: ${message}\n`);

function idle(): void {
  log(IDLE_MESSAGE);
  const keepAlive = setInterval(() => undefined, 2 ** 31 - 1);
  const stop = () => {
    clearInterval(keepAlive);
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

async function main(): Promise<void> {
  if (idlesWithoutToken()) return idle();
  const config = loadConfig();
  const sidecar = createSidecar(config, log);
  const stop = () => {
    setTimeout(() => process.exit(1), 5_000).unref();
    sidecar.stop().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  const port = await sidecar.start();
  log(`listening on ${config.tls ? 'https' : 'http'}://${config.host}:${port}`);
}

main().catch((error: unknown) => {
  process.stderr.write(`slicer-sidecar: ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
});
