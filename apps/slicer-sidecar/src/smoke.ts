// Run in the built image (`node /app/smoke.js`): slices a small model with OrcaSlicer's own profiles through the
// sidecar's interface. Fails when the slicer, its libraries or the profiles are broken.
import { encodeSliceRequest, SLICER_PATHS, type SliceHeader } from '@attraccess/slicer-contract';
import { loadConfig } from './config';
import { createSidecar } from './server';
import { cubePlate } from './testing/cube';

const limits = { timeoutSeconds: 600, maxUnpackedBytes: 64 * 1024 * 1024, maxTriangles: 100_000 };

const JOBS: SliceHeader[] = [
  {
    machine: { vendor: 'BBL', name: 'Bambu Lab A1 mini 0.4 nozzle' },
    process: { vendor: 'BBL', name: '0.20mm Standard @BBL A1M' },
    filaments: [{ vendor: 'BBL', name: 'Bambu PLA Basic @BBL A1M' }],
    output: '3mf',
    limits,
  },
  {
    machine: { vendor: 'Prusa', name: 'Prusa MK4S 0.4 nozzle' },
    process: { vendor: 'Prusa', name: '0.20mm SPEED @MK4S 0.4' },
    filaments: [{ vendor: 'Prusa', name: 'Generic PLA @Prusa MK4S' }],
    output: 'gcode',
    limits,
  },
];

async function main(): Promise<void> {
  const token = 'smoke-test-token-that-nothing-else-uses';
  const config = loadConfig({
    ...process.env,
    SLICER_SIDECAR_AUTH_TOKEN: token,
    SLICER_SIDECAR_BIND_HOST: '127.0.0.1',
  });
  const sidecar = createSidecar({ ...config, port: 0 }, (message) => process.stdout.write(`${message}\n`));
  const port = await sidecar.start();
  try {
    for (const job of JOBS) {
      const response = await fetch(`http://127.0.0.1:${port}${SLICER_PATHS.slice}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: new Uint8Array(encodeSliceRequest(job, cubePlate())),
      });
      const body = Buffer.from(await response.arrayBuffer());
      if (!response.ok) throw new Error(`${job.machine.name}: HTTP ${response.status} ${body.toString('utf8')}`);
      const ok =
        job.output === '3mf' ? body.subarray(0, 2).toString() === 'PK' : /^G1 .*E/m.test(body.toString('utf8'));
      if (!ok || body.length < 1000) throw new Error(`${job.machine.name}: the result is not a sliced file.`);
      process.stdout.write(`${job.machine.name}: ${body.length} bytes\n`);
    }
  } finally {
    await sidecar.stop();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
});
