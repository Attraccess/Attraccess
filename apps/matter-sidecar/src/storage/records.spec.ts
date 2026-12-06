import { fromJson, toJson } from '@matter/main';
import { MemoryStorageBackend } from './backend';
import {
  advanceCounters,
  COUNTER_MARGIN,
  forgetNodeRecords,
  NODE_ID_MARGIN,
  readAttestation,
  readAttestations,
  readFabricFacts,
  readFaults,
  readNextNodeId,
  recordAttestation,
  recordFault,
  recordNodeId,
  sha256Hex,
  UNKNOWN_ATTESTATION,
} from './records';

const SESSIONS = ['controller', 'sessions'];
const JUNE = new Date(Date.UTC(2026, 5, 1));
const after = (ms: number) => new Date(JUNE.getTime() + ms);

const groupCounter = async (backend: MemoryStorageBackend) => {
  const raw = await backend.get(SESSIONS, 'groupDataCounter');
  return raw === null ? null : (fromJson(raw) as number);
};
const setGroupCounter = (backend: MemoryStorageBackend, value: number) =>
  backend.commit([{ type: 'set', context: SESSIONS, values: { groupDataCounter: toJson(value) } }]);

describe('the sidecar records in the storage', () => {
  describe('counters', () => {
    it('jumps both counters on every attach and writes no group counter before matter.js did', async () => {
      const backend = new MemoryStorageBackend();
      const first = await advanceCounters(backend, JUNE);
      expect(await readNextNodeId(backend)).toBe(first);
      expect(await groupCounter(backend)).toBeNull();

      await setGroupCounter(backend, 4_000_000_000);
      expect(await advanceCounters(backend, JUNE)).toBe(first + NODE_ID_MARGIN);
      expect(await groupCounter(backend)).toBe(4_000_000_000 + COUNTER_MARGIN);
    });

    it('wraps the 32 bit group counter', async () => {
      const backend = new MemoryStorageBackend();
      await setGroupCounter(backend, 2 ** 32 - 1);
      await advanceCounters(backend, JUNE);
      expect(await groupCounter(backend)).toBe(COUNTER_MARGIN - 1);
    });

    it('never hands out a node ID again from an older snapshot, however often the sidecar attached since', async () => {
      const live = new MemoryStorageBackend();
      await advanceCounters(live, JUNE);
      const snapshot = live.clone();
      const used = new Set<number>();
      // Reattaches seconds apart, each followed by a few commissionings.
      for (let attach = 1; attach <= 20; attach += 1) {
        const floor = await advanceCounters(live, after(attach * 2_000));
        for (let node = 0; node < 3; node += 1) {
          used.add(floor + node);
          await recordNodeId(live, String(floor + node));
        }
      }
      const restored = await advanceCounters(snapshot, after(60_000));
      expect(restored).toBeGreaterThan(Math.max(...used));
    });

    it('keeps the next node ID above the one just used and never lowers it', async () => {
      const backend = new MemoryStorageBackend();
      expect(await readNextNodeId(backend)).toBe(1);
      await recordNodeId(backend, '41');
      await recordNodeId(backend, '7');
      await recordNodeId(backend, '18446744073709551615');
      expect(await readNextNodeId(backend)).toBe(42);
    });
  });

  it('keeps attestation and fault per node and forgets both with the node', async () => {
    const backend = new MemoryStorageBackend();
    const verified = { status: 'verified', checkedAt: JUNE.toISOString() } as const;
    await recordAttestation(backend, '1', verified);
    await recordFault(backend, '1', 'lock_jammed');
    await recordFault(backend, '2', 'door_jammed');

    expect(await readAttestation(backend, '1')).toEqual(verified);
    expect(await readAttestation(backend, '2')).toEqual(UNKNOWN_ATTESTATION);
    expect((await readAttestations(backend))('1')).toEqual(verified);
    expect((await readAttestations(backend))('constructor')).toEqual(UNKNOWN_ATTESTATION);
    expect([...(await readFaults(backend))]).toEqual([
      ['1', 'lock_jammed'],
      ['2', 'door_jammed'],
    ]);

    await recordFault(backend, '2', null);
    await forgetNodeRecords(backend, '1');
    expect(await readAttestation(backend, '1')).toEqual(UNKNOWN_ATTESTATION);
    expect(await readFaults(backend)).toEqual(new Map());
  });

  it('reads the fabric facts only for a fabric under the stored root certificate', async () => {
    const backend = new MemoryStorageBackend();
    const root = new Uint8Array([1, 2, 3]);
    const store = (context: string, key: string, value: unknown) =>
      backend.commit([{ type: 'set', context: ['controller', context], values: { [key]: toJson(value as never) } }]);

    expect(await readFabricFacts(backend)).toBeNull();
    await store('certificates', 'rootCertBytes', root);
    expect(await readFabricFacts(backend)).toBeNull();
    await store('fabrics', 'fabrics', [{ rootCert: new Uint8Array([9]), fabricId: 5n }]);
    expect(await readFabricFacts(backend)).toBeNull();
    await store('fabrics', 'fabrics', [{ rootCert: root, fabricId: 5n }]);
    expect(await readFabricFacts(backend)).toEqual({ fabricId: '5', rootCertFingerprint: sha256Hex(root) });
  });
});
