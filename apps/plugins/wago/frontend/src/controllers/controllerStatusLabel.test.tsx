import { describe, expect, it } from 'vitest';
import type { CommissioningSession, RuntimeUpdateStatus, WagoController } from '../api/client';
import { controllerStatusLabel, runtimeUpdatePending, type ControllerStatusInput } from './controllerStatusLabel';

const controller = { id: 1, hardwareId: 'cc100', trustState: 'claimed', connectivity: 'online' } as WagoController;
const managed = { management: 'managed', sessionId: 7, update: null } as unknown as RuntimeUpdateStatus;
const verified = { unavailable: false, enrollmentComplete: true, runtimeVerified: true };
const input = (patch: Partial<ControllerStatusInput> = {}): ControllerStatusInput => ({
  controller,
  session: null,
  status: managed,
  unavailable: false,
  enrollmentExpired: false,
  checkingEnrollment: false,
  verification: verified,
  ...patch,
});
const status = (patch: Partial<RuntimeUpdateStatus>) => ({ ...managed, ...patch }) as RuntimeUpdateStatus;

describe('controllerStatusLabel', () => {
  it('names a controller that is not enrolled, and one whose setup is running', () => {
    const untrusted = { ...controller, trustState: 'untrusted' } as WagoController;
    expect(controllerStatusLabel(input({ controller: untrusted }))).toEqual({
      key: 'connectivity.untrusted',
      color: 'warning',
    });
    expect(controllerStatusLabel(input({ controller: untrusted, session: { id: 7 } as CommissioningSession }))).toEqual(
      { key: 'controllers.enrolling', color: 'warning' },
    );
    expect(controllerStatusLabel(input({ controller: untrusted, enrollmentExpired: true }))).toEqual({
      key: 'controllers.attention',
      color: 'warning',
    });
    // An enrolled controller no longer depends on the enrollment of its setup.
    expect(controllerStatusLabel(input({ enrollmentExpired: true })).key).toBe('connectivity.online');
  });

  it.each(['stale', 'runtime_check'] as const)('keeps %s ahead of a pending software update', (connectivity) => {
    expect(
      controllerStatusLabel(
        input({ controller: { ...controller, connectivity }, status: status({ runtimeUpdateRequired: true }) }),
      ),
    ).toEqual({ key: `connectivity.${connectivity}`, color: 'warning' });
  });

  it('shows a software update for a required update, a running one and a different running image', () => {
    const update = { key: 'connectivity.runtime_update', color: 'warning' };
    expect(controllerStatusLabel(input({ status: status({ runtimeUpdateRequired: true }) }))).toEqual(update);
    expect(controllerStatusLabel(input({ controller: { ...controller, connectivity: 'runtime_update' } }))).toEqual(
      update,
    );
    const runtime = {
      runningVersion: '1',
      runningImageId: 'sha256:a',
      desiredVersion: '1',
      desiredImageId: 'sha256:b',
    };
    expect(controllerStatusLabel(input({ status: status({ runtime }) }))).toEqual(update);
    expect(
      controllerStatusLabel(input({ status: status({ runtime: { ...runtime, desiredImageId: 'sha256:a' } }) })),
    ).toEqual({ key: 'connectivity.online', color: 'success' });
  });

  it('shows any other connection state without a colour', () => {
    const unknown = { ...controller, connectivity: 'untrusted' } as WagoController;
    expect(controllerStatusLabel(input({ controller: unknown }))).toEqual({
      key: 'connectivity.untrusted',
      color: 'default',
    });
  });

  it('says when the runtime status or the enrollment check cannot be read', () => {
    const unavailable = { key: 'controllers.unavailable', color: 'warning' };
    expect(controllerStatusLabel(input({ unavailable: true }))).toEqual(unavailable);
    expect(controllerStatusLabel(input({ verification: { ...verified, unavailable: true } }))).toEqual(unavailable);
  });

  it.each([
    ['an incompatible runtime', { controller: { ...controller, compatibilityError: 'too old' } as WagoController }],
    ['a runtime blocker', { status: status({ blocker: 'runtime_assets' }) }],
    [
      'a failed update',
      { status: status({ update: { phase: 'failed', failure: 'storage' } as RuntimeUpdateStatus['update'] }) },
    ],
    ['managed access that needs recovery', { status: status({ management: 'recovery_required' }) }],
    ['a controller that must be enrolled again', { status: status({ management: 'reenrol_required' }) }],
  ])('asks for attention for %s', (_title, patch) => {
    expect(controllerStatusLabel(input(patch))).toEqual({ key: 'controllers.attention', color: 'warning' });
  });

  it('keeps the setup pending until managed access and the enrollment check are done', () => {
    const pending = { key: 'controllers.setupPending', color: 'warning' };
    expect(controllerStatusLabel(input({ status: status({ management: 'pending' }) }))).toEqual(pending);
    expect(controllerStatusLabel(input({ status: status({ management: 'verified' }) }))).toEqual(pending);
    expect(
      controllerStatusLabel(input({ checkingEnrollment: true, verification: { ...verified, runtimeVerified: false } })),
    ).toEqual(pending);
    expect(
      controllerStatusLabel(
        input({ checkingEnrollment: true, verification: { ...verified, enrollmentComplete: false } }),
      ),
    ).toEqual(pending);
    expect(controllerStatusLabel(input({ checkingEnrollment: true }))).toEqual({
      key: 'connectivity.online',
      color: 'success',
    });
    expect(controllerStatusLabel(input({ status: undefined }))).toEqual({
      key: 'connectivity.online',
      color: 'success',
    });
  });
});

describe('runtimeUpdatePending', () => {
  it('needs both image IDs to report a mismatch', () => {
    const runtime = { runningVersion: '1', runningImageId: null, desiredVersion: '1', desiredImageId: 'sha256:b' };
    expect(runtimeUpdatePending(controller, status({ runtime }))).toBe(false);
    expect(runtimeUpdatePending(controller)).toBe(false);
  });
});
