import type { ModuleRef } from '@nestjs/core';
import { licenseStub } from '../license/license-stub.test-fixture';
import {
  ATTRACTAP_MODULE_CHECK_DEADLINE_MS,
  AttractapModuleMetricsCollector,
} from './attractap-module-metrics.collector';
import { MetricsService } from './metrics.service';

describe('AttractapModuleMetricsCollector', () => {
  const setup = () => {
    const license = licenseStub();
    const metrics = new MetricsService({} as never);
    const collector = new AttractapModuleMetricsCollector(metrics, {
      get: () => license.service,
    } as unknown as ModuleRef);
    collector.onModuleInit();
    /** What a scrape reads. */
    const scraped = async () =>
      (await metrics.getMetrics()).match(/^attraccess_attractap_module_available (\S+)$/m)?.[1];
    return { license, collector, scraped };
  };

  afterEach(() => jest.useRealTimers());

  it('shows 1 while the Attractap module is there and 0 while it is missing', async () => {
    const { license, scraped } = setup();
    license.missing.add('sso');
    expect(await scraped()).toBe('1');
    license.missing.add('attractap');
    expect(await scraped()).toBe('0');
    license.missing.clear();
    expect(await scraped()).toBe('1');
  });

  it('reports no missing module when the license cannot be checked: the scrape fails', async () => {
    const { license, scraped } = setup();
    license.failure = new Error('database is away');
    await expect(scraped()).rejects.toThrow('database is away');
  });

  it('does not hold up a metrics collection for longer than the deadline', async () => {
    const { license, collector } = setup();
    license.service.verifyLicense = () => new Promise(() => undefined);
    jest.useFakeTimers();
    const refresh = expect(collector.refresh()).rejects.toThrow('exceeded');
    await jest.advanceTimersByTimeAsync(ATTRACTAP_MODULE_CHECK_DEADLINE_MS);
    await refresh;
  });
});
