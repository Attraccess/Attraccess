// What the sidecar itself keeps in the plugin's storage, next to matter.js's own data: the fabric's public facts as
// matter.js stores them, the counters it advances on every attach, and the per-node facts matter.js does not hold.
import {
  attestationStatusSchema,
  matterId64Schema,
  timestampSchema,
  type StorageChange,
} from '@attraccess/matter-contract';
import { fromJson, toJson } from '@matter/main';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { MatterStorageBackend } from './backend';

/** The matter.js node of the controller; its storage namespace. */
export const CONTROLLER_NODE_ID = 'controller';
/** The sidecar's own namespace beside matter.js's. */
const OWN = 'attraccess';
const ATTESTATION = [OWN, 'attestation'];
const FAULTS = [OWN, 'fault'];
const ALLOCATOR = [OWN, 'allocator'];
const NEXT_NODE_ID = 'nextNodeId';
const SESSIONS = [CONTROLLER_NODE_ID, 'sessions'];
const GROUP_COUNTER = 'groupDataCounter';

const encode = (value: unknown) => toJson(value as never);
const read = async (backend: MatterStorageBackend, context: string[], key: string): Promise<unknown> => {
  const raw = await backend.get(context, key);
  return raw === null ? undefined : fromJson(raw);
};
const setOne = (context: string[], key: string, value: unknown): StorageChange => ({
  type: 'set',
  context,
  values: { [key]: encode(value) },
});

// --- fabric ---------------------------------------------------------------------------------------

export type FabricFacts = { fabricId: string; rootCertFingerprint: string };

export const sha256Hex = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

const sameBytes = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

/** The public identity of the stored fabric, read without starting matter.js; null while there is none. */
export async function readFabricFacts(backend: MatterStorageBackend): Promise<FabricFacts | null> {
  const root = await read(backend, [CONTROLLER_NODE_ID, 'certificates'], 'rootCertBytes');
  const fabrics = await read(backend, [CONTROLLER_NODE_ID, 'fabrics'], 'fabrics');
  if (!(root instanceof Uint8Array) || !Array.isArray(fabrics)) return null;
  for (const entry of fabrics as { rootCert?: unknown; fabricId?: unknown }[]) {
    if (!(entry?.rootCert instanceof Uint8Array) || !sameBytes(entry.rootCert, root)) continue;
    const fabricId = String(entry.fabricId);
    if (!matterId64Schema.safeParse(fabricId).success) continue;
    return { fabricId, rootCertFingerprint: sha256Hex(root) };
  }
  return null;
}

// --- counters -------------------------------------------------------------------------------------

/** Added to the persisted group message counter on every attach. */
export const COUNTER_MARGIN = 1 << 20;
/** Added to the node ID allocator on every attach. */
export const NODE_ID_MARGIN = 1_000;
/** Time since this moment is the least value of both counters, see {@link advanceCounters}. */
const ALLOCATOR_EPOCH = Date.UTC(2026, 0, 1);

/**
 * Run on every attach, before matter.js starts. The storage may be an older database dump, so values used after it was
 * taken must never be handed out again: both counters jump by a margin. A margin alone is not enough when the sidecar
 * attached several times between the dump and its restore, so each also has a floor that only time moves. For node IDs
 * it is the milliseconds since 2026, which no number of attaches outruns. The group counter has 32 bits and moves by
 * the minute; this sidecar sends no group messages. Returns the node ID to allocate from.
 */
export async function advanceCounters(backend: MatterStorageBackend, now: Date = new Date()): Promise<number> {
  const elapsed = Math.max(1, now.getTime() - ALLOCATOR_EPOCH);
  const nodeIdFloor = Math.max(await readNextNodeId(backend), elapsed) + NODE_ID_MARGIN;
  const changes = [setOne(ALLOCATOR, NEXT_NODE_ID, nodeIdFloor)];
  const counter = await read(backend, SESSIONS, GROUP_COUNTER);
  // A uint32 that wraps. Absent until matter.js first wrote it.
  if (typeof counter === 'number') {
    const floor = Math.floor(elapsed / 60_000) * 1_024;
    changes.push(setOne(SESSIONS, GROUP_COUNTER, (Math.max(counter, floor) + COUNTER_MARGIN) % 2 ** 32));
  }
  await backend.commit(changes);
  return nodeIdFloor;
}

export async function readNextNodeId(backend: MatterStorageBackend): Promise<number> {
  const stored = await read(backend, ALLOCATOR, NEXT_NODE_ID);
  return typeof stored === 'number' && Number.isSafeInteger(stored) && stored > 0 ? stored : 1;
}

/**
 * matter.js does not persist its sequential allocator, so the sidecar does: after a commissioning the next ID is above
 * the one just used, and a removed node's ID is not handed out again after a restart.
 */
export async function recordNodeId(backend: MatterStorageBackend, nodeId: string): Promise<void> {
  const next = Number(nodeId) + 1;
  if (!Number.isSafeInteger(next) || next <= (await readNextNodeId(backend))) return;
  await backend.commit([setOne(ALLOCATOR, NEXT_NODE_ID, next)]);
}

// --- per-node records -----------------------------------------------------------------------------

const attestationSchema = z.object({ status: attestationStatusSchema, checkedAt: timestampSchema.nullable() });
export type AttestationRecord = z.infer<typeof attestationSchema>;
export const UNKNOWN_ATTESTATION: AttestationRecord = { status: 'unknown', checkedAt: null };

const attestationOf = (value: unknown): AttestationRecord => {
  const parsed = attestationSchema.safeParse(value);
  return parsed.success ? (parsed.data as AttestationRecord) : UNKNOWN_ATTESTATION;
};

/** The outcome of the attestation done while commissioning: the one fact the device itself cannot tell later. */
export function recordAttestation(backend: MatterStorageBackend, nodeId: string, record: AttestationRecord) {
  return backend.commit([setOne(ATTESTATION, nodeId, record)]);
}

export async function readAttestation(backend: MatterStorageBackend, nodeId: string): Promise<AttestationRecord> {
  return attestationOf(await read(backend, ATTESTATION, nodeId));
}

/** Reads every record once, for a whole list. */
export async function readAttestations(backend: MatterStorageBackend): Promise<(nodeId: string) => AttestationRecord> {
  const values = await backend.values(ATTESTATION);
  return (nodeId) => (Object.hasOwn(values, nodeId) ? attestationOf(fromJson(values[nodeId])) : UNKNOWN_ATTESTATION);
}

/** The devices' active faults, so a jammed lock stays faulted after a restart of the sidecar or the plugin. */
export async function readFaults(backend: MatterStorageBackend): Promise<Map<string, string>> {
  const values = await backend.values(FAULTS);
  return new Map(Object.entries(values).map(([nodeId, raw]) => [nodeId, String(fromJson(raw))]));
}

export function recordFault(backend: MatterStorageBackend, nodeId: string, fault: string | null) {
  return backend.commit([
    fault === null ? { type: 'delete', context: FAULTS, key: nodeId } : setOne(FAULTS, nodeId, fault),
  ]);
}

/** Drops what the sidecar recorded about a node that left the fabric, so a reused node ID never inherits it. */
export function forgetNodeRecords(backend: MatterStorageBackend, nodeId: string) {
  return backend.commit([
    { type: 'delete', context: ATTESTATION, key: nodeId },
    { type: 'delete', context: FAULTS, key: nodeId },
  ]);
}
