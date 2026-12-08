import { HttpException } from '@nestjs/common';
import type { LiveNode, MatterDeviceReadService } from '../devices/live.service';
import { CommandRefusedError } from './refusal';

/**
 * A live read for a command or an on-demand read, with the refusal a client understands when it fails: nothing was
 * sent. An error that is not an HTTP one stays as it is.
 */
export async function asRefusal<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    if (error.getStatus() === 404) throw new CommandRefusedError('unknown_device', 'There is no such device.');
    throw new CommandRefusedError('sidecar_unavailable', 'The Matter sidecar is not available.');
  }
}

/** The node, read live for a command or an on-demand read; see `asRefusal`. */
export const readNode = (reads: Pick<MatterDeviceReadService, 'node'>, nodeId: string): Promise<LiveNode> =>
  asRefusal(() => reads.node(nodeId));
