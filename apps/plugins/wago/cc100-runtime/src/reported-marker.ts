import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runtimeVersion } from '../manifest.json';
import type { RuntimeReadiness } from './runtime/context';

/** The update script deletes this file in the state directory before it starts a container, then waits for it. */
export const REPORTED_MARKER = 'reported';

/**
 * Says once per process that this runtime started and reached the server with its permanent identity: startup is
 * complete, the broker is connected and has acknowledged a heartbeat, and the runtime is ready, or it has no
 * configuration yet and its onboard hardware answers.
 */
export class ReportedMarker {
  private started = false;
  private heartbeat = false;
  private latest?: RuntimeReadiness;
  private written = false;

  constructor(
    private readonly statePath: string,
    private readonly isConnected: () => boolean,
    private readonly onError: (error: unknown) => void,
  ) {}

  startupCompleted(): void {
    this.started = true;
    this.writeWhenReported();
  }

  heartbeatAcknowledged(): void {
    this.heartbeat = true;
    this.writeWhenReported();
  }

  readiness(readiness: RuntimeReadiness): void {
    this.latest = readiness;
    this.writeWhenReported();
  }

  private writeWhenReported(): void {
    const readiness = this.latest;
    if (this.written || !this.started || !this.heartbeat || !readiness || !this.isConnected()) return;
    if (!readiness.ready && (readiness.configurationAccepted || !readiness.hardwareAvailable)) return;
    this.written = true;
    void this.write().catch(this.onError);
  }

  private async write(): Promise<void> {
    const path = join(dirname(this.statePath), REPORTED_MARKER);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(`${path}.next`, runtimeVersion);
    await rename(`${path}.next`, path);
  }
}
