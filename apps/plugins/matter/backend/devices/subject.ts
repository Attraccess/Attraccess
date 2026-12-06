// Who an audit entry is about. The subject ID comes deterministically from the fabric and node ID, so a node's history
// is found without any table of the plugin, and the details carry everything needed to read the entry on its own.
import type { DeviceFacts } from '@attraccess/matter-contract';
import { createHash } from 'node:crypto';

export type Detail = string | number | boolean;

export type AuditSubject =
  | {
      type: 'matter.node';
      /** Null only when nothing could tell the fabric any more (the sidecar is gone). */
      fabricId: string | null;
      nodeId: string;
      endpointId?: number | null;
      device?: DeviceFacts | null;
    }
  | { type: 'matter.fabric'; fabricId: string }
  | { type: 'matter.commissioning_session'; sessionId: string };

/** The host wants a positive safe-integer subject ID: 52 bits of the hash. */
export function auditSubjectId(ref: string): number {
  const value = Number.parseInt(createHash('sha256').update(ref).digest('hex').slice(0, 13), 16);
  return value > 0 ? value : 1;
}

/** The identity of a node across restarts: node IDs are unique only within a fabric. */
export const nodeKey = (fabricId: string | null, nodeId: string) => `${fabricId ?? ''}:${nodeId}`;

export function subjectRef(subject: AuditSubject): string {
  switch (subject.type) {
    case 'matter.node':
      return nodeKey(subject.fabricId, subject.nodeId);
    case 'matter.fabric':
      return subject.fabricId;
    case 'matter.commissioning_session':
      return subject.sessionId;
  }
}

/** `<name> (<vendor> <product>, node <id>)`, or what of it is known. */
export function subjectLabel(nodeId: string, device: DeviceFacts | null | undefined): string {
  const product = [device?.vendorName, device?.productName].filter(Boolean).join(' ');
  const inner = [product, `node ${nodeId}`].filter(Boolean).join(', ');
  return device?.nodeLabel ? `${device.nodeLabel} (${inner})` : product ? inner : `node ${nodeId}`;
}

/** Only the fields that are present: audit details reject null. */
export function compact(fields: Record<string, Detail | undefined | null>): Record<string, Detail> {
  const result: Record<string, Detail> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== '') result[key] = value;
  }
  return result;
}

/** The details every entry about a subject carries. */
export function snapshotOf(subject: AuditSubject): Record<string, Detail> {
  if (subject.type === 'matter.fabric') {
    return { subjectLabel: `Matter fabric ${subject.fabricId}`, fabricId: subject.fabricId };
  }
  if (subject.type === 'matter.commissioning_session') {
    return { subjectLabel: `Matter commissioning session ${subject.sessionId}` };
  }
  const { fabricId, nodeId, endpointId, device } = subject;
  return compact({
    subjectLabel: subjectLabel(nodeId, device),
    fabricId,
    nodeId,
    endpointId,
    uniqueId: device?.uniqueId,
    nodeLabel: device?.nodeLabel,
    vendorName: device?.vendorName,
    productName: device?.productName,
    serialNumber: device?.serialNumber,
  });
}
