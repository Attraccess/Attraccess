// What identifies a device towards Attraccess: its Matter node ID, which stays when its address changes.
import { matterId64Schema } from '@attraccess/matter-contract';
import { HttpException } from '@nestjs/common';

export const isNodeId = (value: string): boolean => matterId64Schema.safeParse(value).success;

/** A device's name: its label, else its product, else its node ID. */
export const titleOf = (node: { nodeId: string; nodeLabel?: string | null; productName?: string | null }) =>
  node.nodeLabel || node.productName || `Matter ${node.nodeId}`;

/** Whether a live read failed because the fabric has no such device, or there is no fabric, rather than for now. */
export const hasLeft = (error: unknown): boolean =>
  error instanceof HttpException &&
  (error.getStatus() === 404 || (error.getResponse() as { code?: string }).code === 'fabric_absent');

/** The device's page in the app (the host's device page for every provider). */
export const pageOf = (nodeId: string) => `/devices/matter/${nodeId}`;
