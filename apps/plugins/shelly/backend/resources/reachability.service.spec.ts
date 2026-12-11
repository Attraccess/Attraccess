import type { ShellyProbeService } from '../devices/discovery/probe.service';
import {
  REACHABILITY_CACHE_MS,
  REACHABILITY_PARALLEL,
  REACHABILITY_TIMEOUT_MS,
  ShellyReachabilityService,
} from './reachability.service';

function setup(probe: (ip: string) => Promise<unknown>) {
  const probes = { probe: jest.fn(probe) };
  const service = new ShellyReachabilityService(probes as unknown as ShellyProbeService);
  const clock = { now: 1_000 };
  service.clock = () => clock.now;
  return { service, probes, clock };
}

const target = (id: number) => ({ id, ipAddress: `192.0.2.${id}` });
const targets = (from: number, count: number) => Array.from({ length: count }, (_, index) => target(from + index));
const cacheOf = (service: ShellyReachabilityService) => (service as unknown as { cache: Map<number, unknown> }).cache;

/** A probe that records how many run at once and answers when released. */
function gatedProbe() {
  const state = { running: 0, peak: 0, release: [] as (() => void)[] };
  const probe = async () => {
    state.running++;
    state.peak = Math.max(state.peak, state.running);
    await new Promise<void>((resolve) => state.release.push(resolve));
    state.running--;
  };
  return { state, probe };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('Shelly reachability', () => {
  it('pins the bounds: 3 s timeout, 4 probes at once, answers kept 30 s', () => {
    expect(REACHABILITY_TIMEOUT_MS).toBe(3000);
    expect(REACHABILITY_PARALLEL).toBe(4);
    expect(REACHABILITY_CACHE_MS).toBe(30_000);
  });

  it('probes with the short timeout and reports online or offline with the reason', async () => {
    const { service, probes } = setup(async (ip) => {
      if (ip.endsWith('.2')) throw new Error('probe of http://192.0.2.2/shelly failed: timeout');
      return {};
    });
    const results = await service.check([target(1), target(2)]);
    expect(probes.probe).toHaveBeenCalledWith('192.0.2.1', REACHABILITY_TIMEOUT_MS);
    expect(results.map((result) => [result.reachability, result.error])).toEqual([
      ['online', null],
      ['offline', 'probe of http://192.0.2.2/shelly failed: timeout'],
    ]);
  });

  it('runs at most 4 probes at once across concurrent callers', async () => {
    const { state, probe } = gatedProbe();
    const { service, probes } = setup(probe);
    const first = service.check(targets(1, 6));
    const second = service.check(targets(11, 6));
    await flush();
    expect(state.running).toBe(REACHABILITY_PARALLEL);
    while (state.release.length > 0) {
      state.release.shift()?.();
      await flush();
      expect(state.running).toBeLessThanOrEqual(REACHABILITY_PARALLEL);
    }
    expect(await first).toHaveLength(6);
    expect(await second).toHaveLength(6);
    expect(state.peak).toBe(REACHABILITY_PARALLEL);
    expect(probes.probe).toHaveBeenCalledTimes(12);
  });

  it('shares one running probe between concurrent callers for the same device', async () => {
    const { state, probe } = gatedProbe();
    const { service, probes } = setup(probe);
    const first = service.check([target(1)]);
    const second = service.check([target(1)]);
    await flush();
    state.release.shift()?.();
    expect(await first).toEqual(await second);
    expect(probes.probe).toHaveBeenCalledTimes(1);
  });

  it('keeps an offline answer too', async () => {
    const { service, probes } = setup(async () => {
      throw new Error('unreachable');
    });
    await service.check([target(1)]);
    const [again] = await service.check([target(1)]);
    expect(again.reachability).toBe('offline');
    expect(probes.probe).toHaveBeenCalledTimes(1);
  });

  it('answers a device from the cache for 30 s from the probe start, unless its address changed', async () => {
    const { service, probes, clock } = setup(async () => ({}));
    await service.check([target(1)]);
    clock.now += REACHABILITY_CACHE_MS - 1;
    await service.check([target(1)]);
    expect(probes.probe).toHaveBeenCalledTimes(1);
    await service.check([{ id: 1, ipAddress: '192.0.2.99' }]);
    expect(probes.probe).toHaveBeenCalledTimes(2);
    clock.now += REACHABILITY_CACHE_MS;
    await service.check([{ id: 1, ipAddress: '192.0.2.99' }]);
    expect(probes.probe).toHaveBeenCalledTimes(3);
  });

  it('stamps an answer when its probe starts, not when it was asked for', async () => {
    const { state, probe } = gatedProbe();
    const { service, probes, clock } = setup(probe);
    const pending = service.check(targets(1, REACHABILITY_PARALLEL + 1));
    await flush();
    // The fifth device waits for a slot; it starts 10 s later.
    clock.now += 10_000;
    state.release.shift()?.();
    await flush();
    while (state.release.length > 0) state.release.shift()?.();
    await pending;
    const [fifth] = await service.check([target(REACHABILITY_PARALLEL + 1)]);
    expect(fifth.checkedAt).toBe(new Date(11_000).toISOString());
    clock.now = 1_000 + REACHABILITY_CACHE_MS + 1;
    // Expired for the first four, still fresh for the fifth.
    const later = service.check([target(1), target(REACHABILITY_PARALLEL + 1)]);
    await flush();
    state.release.shift()?.();
    await later;
    expect(probes.probe).toHaveBeenCalledTimes(REACHABILITY_PARALLEL + 2);
  });

  it('drops expired answers, so a deleted device does not stay cached', async () => {
    const { service, clock } = setup(async () => ({}));
    await service.check([target(1), target(2)]);
    expect([...cacheOf(service).keys()]).toEqual([1, 2]);
    clock.now += REACHABILITY_CACHE_MS;
    await service.check([target(2)]);
    expect([...cacheOf(service).keys()]).toEqual([2]);
  });
});
