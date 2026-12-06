import type { OperationResponse } from '@attraccess/matter-contract';
import { BasicInformationClient, BridgedDeviceBasicInformationClient } from '@matter/main/behaviors';
import { NodeConnectionState } from '@matter/main/node';
import { StatusResponseError } from '@matter/main/types';
import { ApiError } from '../api-error';
import type { FabricManager } from '../fabric/manager';
import { NODE_LABEL_ATTRIBUTE } from '../inventory/describe';
import { findPeer, isStepTimeout, requireController, withTimeout } from './peers';

const WRITE_TIMEOUT_MS = 8_000;
/** The cached name follows a confirmed write by a moment; a read right after the write must not see the old one. */
const CACHE_WAIT_MS = 2_000;
const CACHE_POLL_MS = 20;

/**
 * True when the device itself answered the write with an error status (CONSTRAINT_ERROR for a name it finds too long,
 * for example). matter.js may wrap the status in a transaction error, so the whole cause chain is searched.
 */
export function isDeviceRefusal(error: unknown): boolean {
  return StatusResponseError.of(error)?.received === true;
}

/**
 * Writes the NodeLabel of the node (endpoint 0) or of a bridged endpoint: the device's own name, which every
 * controller of the device sees. Never retried; a write that outlasts its time is reported as `timeout`, a name the
 * device refuses as `label_rejected`, and any other failure as `device_unreachable`.
 */
export async function writeNodeLabel(
  manager: FabricManager,
  nodeId: string,
  endpointId: number,
  label: string,
  signal: AbortSignal,
): Promise<OperationResponse<'nodes.label.write'>> {
  const peer = findPeer(requireController(manager), nodeId);
  if (!peer.endpoints.has(endpointId)) throw new ApiError('not_found', 'The node has no such endpoint.');
  const endpoint = peer.endpoints.for(endpointId);
  const behavior = endpointId === 0 ? BasicInformationClient : BridgedDeviceBasicInformationClient;
  const state = (endpoint.state as Record<string, { attributeList?: number[] } | undefined>)[behavior.id];
  if (!state?.attributeList?.includes(NODE_LABEL_ATTRIBUTE)) {
    throw new ApiError('label_not_writable', 'This part of the device has no name that can be written.');
  }
  if (peer.lifecycle.connectionState !== NodeConnectionState.Connected) {
    throw new ApiError('device_unreachable', 'The device is not connected. Nothing was changed.');
  }
  if (signal.aborted) throw new ApiError('timeout', 'The request deadline passed. Nothing was changed.');
  const write = Promise.resolve(endpoint.setStateOf(behavior as never, { nodeLabel: label } as never));
  try {
    await withTimeout(write, WRITE_TIMEOUT_MS, signal);
  } catch (error) {
    if (isStepTimeout(error)) {
      throw new ApiError('timeout', 'The device did not confirm the new name in time. Check it before trying again.');
    }
    if (isDeviceRefusal(error)) {
      throw new ApiError(
        'label_rejected',
        'The device refused this name. It may be too long or contain characters the device does not accept.',
      );
    }
    throw new ApiError(
      'device_unreachable',
      'The device could not be reached while the name was written. Check its name before trying again.',
    );
  }
  const cached = () => (endpoint.state as Record<string, { nodeLabel?: string } | undefined>)[behavior.id]?.nodeLabel;
  for (const until = Date.now() + CACHE_WAIT_MS; cached() !== label && Date.now() < until && !signal.aborted;) {
    await new Promise<void>((resolve) => setTimeout(resolve, CACHE_POLL_MS));
  }
  return { nodeId, endpointId, label };
}
