import { EventEmitter2 } from '@nestjs/event-emitter';
import { PluginLicenseWatcher } from '../plugin-system/license/plugin-license-watcher.service';
import { PluginModule } from '../plugin-system/plugin.module';
import { PluginService } from '../plugin-system/plugin.service';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import { LicenseExpiryService, MAX_EXPIRY_TIMER_MS } from './license-expiry.service';

describe('LicenseExpiryService', () => {
  const start = new Date('2026-06-01T00:00:00.000Z');
  let keys: { expiresAt?: string }[];
  let events: { emit: jest.Mock };
  let service: LicenseExpiryService;

  const at = (ms: number) => new Date(start.getTime() + ms).toISOString();

  beforeEach(() => {
    jest.useFakeTimers({ now: start });
    keys = [];
    events = { emit: jest.fn() };
    service = new LicenseExpiryService({ getLicenseKeyStates: async () => keys } as never, events as never);
  });
  afterEach(() => {
    service.onApplicationShutdown();
    jest.useRealTimers();
  });

  it('fires at the earliest future expiry of all keys and announces a license change', async () => {
    keys = [{ expiresAt: at(3_600_000) }, { expiresAt: at(60_000) }, { expiresAt: at(-1_000) }, {}];
    await service.schedule();
    await jest.advanceTimersByTimeAsync(59_000);
    expect(events.emit).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(3_000);
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);
  });

  it('reschedules after a key change and drops the old timer', async () => {
    keys = [{ expiresAt: at(60_000) }];
    await service.schedule();
    keys = [{ expiresAt: at(120_000) }];
    await service.onLicenseKeyChanged();
    await jest.advanceTimersByTimeAsync(90_000);
    expect(events.emit).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(40_000);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('waits in steps of at most 24 hours for a far expiry, and announces only the real one', async () => {
    keys = [{ expiresAt: at(3 * MAX_EXPIRY_TIMER_MS + 5_000) }];
    await service.schedule();
    for (let day = 0; day < 3; day++) await jest.advanceTimersByTimeAsync(MAX_EXPIRY_TIMER_MS);
    expect(events.emit).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('schedules nothing without a future expiry, and nothing after shutdown', async () => {
    keys = [{ expiresAt: at(-5) }, {}];
    await service.schedule();
    expect(jest.getTimerCount()).toBe(0);
    keys = [{ expiresAt: at(1_000) }];
    service.onApplicationShutdown();
    await service.schedule();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('runs the plugin restart logic when a key expires while the API runs', async () => {
    PluginModule.configure({ DISABLE_PLUGINS: false });
    const emitter = new EventEmitter2();
    const requestRestart = jest.fn();
    const modulesNow = ['wago'];
    jest.spyOn(PluginService, 'licenseDecisionChanges').mockImplementation((next) => !next?.valid);
    const watcher = new PluginLicenseWatcher(
      {
        get: () => ({
          getLicenseData: async () => ({ valid: modulesNow.length > 0, modules: modulesNow, reason: 'none' }),
        }),
      } as never,
      { requestRestart } as never,
    );
    emitter.on(LICENSE_KEY_CHANGED_EVENT, () => watcher.onLicenseKeyChanged());
    service = new LicenseExpiryService({ getLicenseKeyStates: async () => keys } as never, emitter);
    emitter.on(LICENSE_KEY_CHANGED_EVENT, () => service.onLicenseKeyChanged());

    keys = [{ expiresAt: at(60_000) }];
    await service.schedule();
    // After the expiry no key is left: the license has no valid key, which the plugins have to notice.
    modulesNow.length = 0;
    keys = [];
    await jest.advanceTimersByTimeAsync(62_000);
    // `valid: false` with a reason other than "not configured" keeps the API running (never restart into a refusal)
    expect(requestRestart).not.toHaveBeenCalled();
    // With a remaining valid license that lacks the module, the decision changes and the API restarts.
    modulesNow.push('billing');
    keys = [{ expiresAt: at(120_000) }];
    await service.schedule();
    jest.spyOn(PluginService, 'licenseDecisionChanges').mockReturnValue(true);
    await jest.advanceTimersByTimeAsync(70_000);
    expect(requestRestart).toHaveBeenCalledTimes(1);
  });

  it('survives a failing key read', async () => {
    service = new LicenseExpiryService(
      {
        getLicenseKeyStates: async () => {
          throw new Error('db');
        },
      } as never,
      events as never,
    );
    await expect(service.schedule()).resolves.toBeUndefined();
    expect(jest.getTimerCount()).toBe(0);
  });
});
