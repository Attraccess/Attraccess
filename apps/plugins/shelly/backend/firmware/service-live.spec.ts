import { ShellyFirmwareService } from './service.service';
import { ShellyHttpClient } from '../communication/http-client';

describe('Shelly bundled firmware status', () => {
  it('shares device reads between subscribers and stops sampling once the last one leaves', async () => {
    jest.useFakeTimers();
    try {
      const firmware = new ShellyFirmwareService({} as ShellyHttpClient);
      const status = {
        generation: 2,
        currentVersion: '1',
        available: { stable: '2', beta: null },
        hasUpdate: true,
        state: 'idle',
        fetchedAt: 'now',
      } as const;
      const read = jest.fn(async () => status);
      const first = jest.fn(),
        second = jest.fn();
      const a = firmware.observe(1, read).subscribe(first);
      const b = firmware.observe(1, read).subscribe(second);
      await jest.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(1);
      a.unsubscribe();
      await jest.advanceTimersByTimeAsync(5_000);
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(2);
      expect(read).toHaveBeenCalledTimes(2);
      b.unsubscribe();
      await jest.advanceTimersByTimeAsync(60_000);
      expect(read).toHaveBeenCalledTimes(2);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
