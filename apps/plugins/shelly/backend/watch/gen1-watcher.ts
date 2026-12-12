// Gen1 devices have no channel Attraccess can open to be told about changes, so a watched one is asked every few seconds.
// An output switched on and off again between two polls goes unnoticed.
import type { ShellyDeviceApiService } from '../communication/device-api.service';
import { DeviceWatcher, type WatcherContext } from './device-watcher';

export const POLL_INTERVAL_MS = 5000;
const POLL_TIMEOUT_MS = 3000;

export class Gen1Watcher extends DeviceWatcher {
  constructor(
    context: WatcherContext,
    private readonly deviceApi: Pick<ShellyDeviceApiService, 'getStatus'>,
    private readonly intervalMs = POLL_INTERVAL_MS,
  ) {
    super(context, intervalMs);
  }

  protected async observe(settled: () => void): Promise<void> {
    while (!this.isStopped) {
      const startedAt = Date.now();
      const status = await this.context.credentials.callDevice(this.context.device, (target) =>
        this.deviceApi.getStatus(target, { timeoutMs: POLL_TIMEOUT_MS }),
      );
      settled();
      this.report(status, 'device_read');
      await this.sleep(Math.max(0, this.intervalMs - (Date.now() - startedAt)));
    }
  }
}
