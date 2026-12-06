import { SidecarRequestError } from '../client/errors';
import { ADMIN, createMatterHarness, type MatterHarness } from '../testing/matter-harness.test-utils';

describe('the fabric', () => {
  let h: MatterHarness;
  beforeEach(() => (h = createMatterHarness()));
  afterEach(() => h.close());

  it('is what the sidecar says now; nothing is recorded', async () => {
    expect(await h.fabric.status()).toEqual({
      connected: true,
      storage: 'attached',
      fabric: { state: 'initialized', fabricId: '4242', rootCertFingerprint: 'a'.repeat(64) },
      canCreateFabric: false,
    });
    h.fake.storageAttached = false;
    expect(await h.fabric.status()).toMatchObject({ fabric: { state: 'unknown', fabricId: null } });
    expect(await h.fabric.readiness()).toEqual({ state: 'unreachable' });
    h.fake.setState('degraded');
    expect(await h.fabric.readiness()).toEqual({ state: 'not_connected' });
  });

  it('is created only when an administrator asks, and audited', async () => {
    h.fake.fabricId = null;
    expect(await h.fabric.readiness()).toEqual({ state: 'no_fabric' });
    expect(h.fake.sent('fabric.create')).toEqual([]);
    expect(await h.fabric.create('Workshop', ADMIN)).toMatchObject({ fabric: { state: 'initialized' } });
    expect(h.fake.sent('fabric.create')).toEqual([{ body: { label: 'Workshop' } }]);
    expect(h.last('matter.fabric_created')?.details).toEqual({
      subjectLabel: 'Matter fabric 4242',
      fabricId: '4242',
    });
  });

  it('says why a fabric could not be created', async () => {
    h.fake.handlers['fabric.create'] = () => {
      throw new SidecarRequestError('exists', { code: 'fabric_exists' });
    };
    await expect(h.fabric.create(undefined, ADMIN)).rejects.toMatchObject({ status: 409 });
    expect(h.gate.busy).toBe(false);
    expect(h.actions()).toEqual([]);
  });
});
