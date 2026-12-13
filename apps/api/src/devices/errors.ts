import type { FlowFailureKind } from '../resources/flows/node-executors/node-executor.interface';

/** The device, part, state, event or action a node names no longer exists. */
export class DeviceTargetGoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeviceTargetGoneError';
  }
}

export const GONE = {
  device: 'The device no longer exists.',
  part: 'This part of the device no longer exists.',
  state: 'This part of the device no longer has this state.',
  event: 'This part of the device no longer has this event.',
  action: 'This part of the device no longer has this action.',
} as const;

export const NOT_CONFIGURED = 'The device node is not completely configured.';

/** A device node failed and still has something to say under its label: what was asked of which device, and why not. */
export class DeviceNodeFailure extends Error {
  constructor(
    message: string,
    readonly kind: FlowFailureKind,
    /** Replaces what stood under the node's label, so an earlier node's value never passes for this one's. */
    readonly payload: Record<string, unknown>,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DeviceNodeFailure';
  }
}
