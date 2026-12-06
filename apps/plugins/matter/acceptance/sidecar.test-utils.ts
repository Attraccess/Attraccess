// The real Matter sidecar (real matter.js controller) for acceptance, with its test seams and without any storage of
// its own: only the plugin attaches, over the real storage channel.
import type { EventEnvelope } from '@attraccess/matter-contract';
import { createServer } from 'node:net';
import type { SidecarConfig } from '../../../matter-sidecar/src/config';
import {
  loadMatterPlatform,
  type FabricTuning,
  type MatterPlatform,
} from '../../../matter-sidecar/src/matter-platform';
import {
  http,
  REAL_CONTROLLER_DEADLINE_MS,
  startSidecar,
  validHeaders,
  type HttpResult,
  type Running,
} from '../../../matter-sidecar/src/testing/harness';

export type SidecarOptions = { tuning?: FabricTuning; config?: Partial<SidecarConfig> };

export type SidecarRig = Running & {
  platform(): MatterPlatform;
  /** Every event the sidecar published since it started, in order. */
  events: EventEnvelope[];
  /** A request straight to the sidecar, past the plugin. */
  call(method: string, path: string, body?: unknown): Promise<HttpResult>;
};

export async function startRig(port: number, options: SidecarOptions = {}): Promise<SidecarRig> {
  let platform: MatterPlatform | undefined;
  const running = await startSidecar(
    { requestDeadlineMs: REAL_CONTROLLER_DEADLINE_MS, port, ...options.config },
    { loadPlatform: async (context) => (platform = await loadMatterPlatform(context, options.tuning)) },
  );
  const events: EventEnvelope[] = [];
  running.sidecar.stream.subscribe((event) => events.push(event));
  return {
    ...running,
    events,
    platform: () => platform as MatterPlatform,
    call(method, path, body) {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      return http(running.port, method, path, {
        headers: {
          ...validHeaders(),
          'content-type': 'application/json',
          ...(payload === undefined ? {} : { 'content-length': String(Buffer.byteLength(payload)) }),
        },
        body: payload,
      });
    },
  };
}

export async function freeTcpPort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}
