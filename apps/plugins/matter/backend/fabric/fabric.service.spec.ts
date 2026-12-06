import type { StorageState } from '../../shared/fabric';
import { SidecarRequestError } from '../client/errors';
import { MatterOperationGate } from '../commissioning/operation-gate';
import type { MatterConnectionService } from '../connection/connection.service';
import { ADMIN, createMatterHarness, type MatterHarness } from '../testing/matter-harness.test-utils';
import { MatterFabricService } from './fabric.service';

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
    expect(await h.fabric.readiness()).toEqual({ state: 'unreachable', storage: 'attached' });
    h.fake.setState('degraded');
    expect(await h.fabric.readiness()).toEqual({ state: 'not_connected', storage: 'attached' });
  });

  it.each<StorageState>(['insecure_transport', 'owned_elsewhere', 'failed', 'detached'])(
    'says the storage state (%s) with a fabric it cannot read',
    async (state) => {
      h.fake.storageAttached = false;
      const storage = { status: () => ({ state, since: new Date().toISOString() }) };
      const connection = { connection: h.fake } as unknown as MatterConnectionService;
      const fabric = new MatterFabricService(connection, storage, new MatterOperationGate(), {} as never, h.bus);
      expect(await fabric.readiness()).toEqual({ state: 'unreachable', storage: state });
      expect(await fabric.status()).toMatchObject({ storage: state, fabric: { state: 'unknown' } });
    },
  );

  it('is created only when an administrator asks, and audited', async () => {
    h.fake.fabricId = null;
    expect(await h.fabric.readiness()).toEqual({ state: 'no_fabric', storage: 'attached' });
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
