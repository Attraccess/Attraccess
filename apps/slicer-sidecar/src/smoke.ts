// Run in the built image (`node /app/smoke.js`): slices cubes with OrcaSlicer's own profiles through the sidecar's
// interface, one and two filaments. Fails when the slicer, its libraries or the profiles are broken, or when a cube is
// not printed where it stands and with its filament.
import { loadConfig } from './config';
import { runSmoke, SMOKE_JOBS } from './smoke-run';

const config = loadConfig({
  ...process.env,
  SLICER_SIDECAR_AUTH_TOKEN: 'smoke-test-token-that-nothing-else-uses',
  SLICER_SIDECAR_BIND_HOST: '127.0.0.1',
});

runSmoke({ ...config, port: 0 }, SMOKE_JOBS, (message) => process.stdout.write(`${message}\n`)).catch(
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  },
);
