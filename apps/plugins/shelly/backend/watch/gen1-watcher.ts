// Gen1 devices have no channel Attraccess can open to be told about changes, so a watched one is asked every few seconds.
// An output switched on and off again between two polls goes unnoticed.
import type { ShellyDeviceApiService } from '../communication/device-api.service';
import type { ShellySessionService } from '../communication/session.service';
import { DeviceWatcher, type WatcherContext } from './device-watcher';

export const POLL_INTERVAL_MS = 5000;
const POLL_TIMEOUT_MS = 3000;

export class Gen1Watcher extends DeviceWatcher {
  constructor(
    context: WatcherContext,
    private readonly sessions: Pick<ShellySessionService, 'assertHttpDevice'>,
    private readonly deviceApi: Pick<ShellyDeviceApiService, 'getStatus'>,
    private readonly intervalMs = POLL_INTERVAL_MS,
  ) {
    super(context, intervalMs);
  }

  protected async observe(settled: () => void): Promise<void> {
    const { device, credentials } = this.context;
    // Once per phase: an address changes hands only while the device does not answer.
    await this.sessions.assertHttpDevice(device, POLL_TIMEOUT_MS);
    while (!this.isStopped) {
      const startedAt = Date.now();
      const status = await credentials.callDevice(device, (target) =>
        this.deviceApi.getStatus(target, { timeoutMs: POLL_TIMEOUT_MS }),
      );
      settled();
      this.report(status);
      await this.sleep(Math.max(0, this.intervalMs - (Date.now() - startedAt)));
    }
  }
}
