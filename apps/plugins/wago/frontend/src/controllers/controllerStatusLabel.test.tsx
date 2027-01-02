import { describe, expect, it } from 'vitest';
import type { WagoController } from '../api/client';
import { controllerStatusLabel } from './controllerStatusLabel';

const controller = { trustState: 'claimed', connectivity: 'online', compatibilityError: null } as WagoController;

describe('controllerStatusLabel', () => {
  it.each([
    [{}, false, 'connectivity.online'],
    [{}, true, 'controllers.setupPending'],
    [{ compatibilityError: 'old protocol' }, true, 'controllers.attention'],
    [{ connectivity: 'stale' as const }, false, 'connectivity.stale'],
    [{ connectivity: 'offline' as never }, false, 'connectivity.offline'],
    [{ trustState: 'untrusted' as const }, false, 'connectivity.untrusted'],
    [{ trustState: 'untrusted' as const }, true, 'controllers.enrolling'],
  ])('labels %o with setup unfinished %s as %s', (patch, setupUnfinished, key) => {
    expect(controllerStatusLabel({ ...controller, ...patch }, setupUnfinished).key).toBe(key);
  });
});
