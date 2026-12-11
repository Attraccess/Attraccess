import type { ShellyProbeService } from '../devices/discovery/probe.service';
import {
  REACHABILITY_CACHE_MS,
  REACHABILITY_PARALLEL,
  REACHABILITY_TIMEOUT_MS,
  ShellyReachabilityService,
} from './reachability.service';

function setup(probe: (ip: string) => Promise<unknown>) {
  const probes = { probe: jest.fn(probe) };
  return { service: new ShellyReachabilityService(probes as unknown as ShellyProbeService), probes };
}

const target = (id: number) => ({ id, ipAddress: `192.0.2.${id}` });

describe('Shelly reachability', () => {
  it('probes with a short timeout and reports online or offline with the reason', async () => {
    const { service, probes } = setup(async (ip) => {
      if (ip.endsWith('.2')) throw new Error('probe of http://192.0.2.2/shelly failed: timeout');
      return {};
    });
    const results = await service.check([target(1), target(2)]);
    expect(probes.probe).toHaveBeenCalledWith('192.0.2.1', REACHABILITY_TIMEOUT_MS);
    expect(REACHABILITY_TIMEOUT_MS).toBe(3000);
    expect(results.map((result) => [result.reachability, result.error])).toEqual([
      ['online', null],
      ['offline', 'probe of http://192.0.2.2/shelly failed: timeout'],
    ]);
  });

  it(`runs at most ${REACHABILITY_PARALLEL} probes at once`, async () => {
    let running = 0;
    let peak = 0;
    const { service } = setup(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
    });
    const results = await service.check(Array.from({ length: 10 }, (_, index) => target(index + 1)));
    expect(results).toHaveLength(10);
    expect(peak).toBe(REACHABILITY_PARALLEL);
  });

  it('answers a device from the cache for 30 s, unless its address changed', async () => {
    const { service, probes } = setup(async () => ({}));
    await service.check([target(1)], 1_000);
    await service.check([target(1)], 1_000 + REACHABILITY_CACHE_MS - 1);
    expect(probes.probe).toHaveBeenCalledTimes(1);
    await service.check([{ id: 1, ipAddress: '192.0.2.99' }], 1_000 + REACHABILITY_CACHE_MS - 1);
    expect(probes.probe).toHaveBeenCalledTimes(2);
    await service.check([{ id: 1, ipAddress: '192.0.2.99' }], 1_000 + 2 * REACHABILITY_CACHE_MS);
    expect(probes.probe).toHaveBeenCalledTimes(3);
  });
});
