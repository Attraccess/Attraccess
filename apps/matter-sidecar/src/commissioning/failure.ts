import type { CarrierReason, CommissioningFailure } from '@attraccess/matter-contract';
import { AlreadyCommissionedError } from './flow';

/** What the classifier needs to know about the attempt besides the error itself. */
export type FailureContext = {
  /** The session step when the error surfaced. */
  step: string | null;
  cancelRequested: boolean;
  deadlineExpired: boolean;
  /** The attestation callback rejected the device. */
  attestationFailed: boolean;
  /** The sidecar is shutting down and aborted the attempt. */
  interrupted: boolean;
  attestationFindings: string[];
  /** The session commissions over Bluetooth. */
  bluetooth?: boolean;
  /** Why the Bluetooth carrier went away, when it did. */
  carrierReason?: CarrierReason;
};

/** Steps after which the device may leave Bluetooth for Wi-Fi on its own: a carrier loss then is no failure. */
const AFTER_BLUETOOTH: ReadonlySet<string> = new Set(['network_setup', 'case', 'interrogating', 'completed']);

/** Whether the device may drop the Bluetooth link at this step without failing the attempt. */
export const carrierMayLeave = (step: string | null): boolean => AFTER_BLUETOOTH.has(step ?? '');

/** The errors an error is made of: its cause and, for an aggregate (matter.js discovery), every member. */
function parts(error: unknown): unknown[] {
  if (!(error instanceof Error)) return [];
  const members = (error as { errors?: unknown }).errors;
  return [error.cause, ...(Array.isArray(members) ? members : [])];
}

/** The class names of an error and everything it is made of. matter.js error classes are matched by name, not by import. */
export function errorNames(error: unknown): string[] {
  const names: string[] = [];
  const seen = new Set<unknown>();
  const visit = (current: unknown) => {
    if (!(current instanceof Error) || seen.has(current)) return;
    seen.add(current);
    for (let proto: object | null = current; proto && proto !== Error.prototype; proto = Object.getPrototypeOf(proto)) {
      names.push(proto.constructor.name);
    }
    parts(current).forEach(visit);
  };
  visit(error);
  return names;
}

const has = (names: string[], ...wanted: string[]) => wanted.some((name) => names.includes(name));

/** What a Bluetooth carrier that went away throws, whoever took it down. */
const CARRIER_ERRORS = ['CarrierUnavailableError', 'GattCarrierError', 'BleDisconnectedError', 'BleChannelClosedError'];

/** What matter.js throws when the device stops answering during PASE. */
const PASE_TIMEOUTS = [
  'PairRetransmissionLimitReachedError',
  'RetransmissionLimitReachedError',
  'NoResponseTimeoutError',
];

export function existingNodeIdOf(error: unknown): string | undefined {
  if (error instanceof AlreadyCommissionedError) return error.existingNodeId || undefined;
  for (const part of parts(error)) {
    const found = existingNodeIdOf(part);
    if (found) return found;
  }
  return undefined;
}

/** Maps whatever matter.js threw to one of the contract's failure codes. Never includes a message: errors may carry codes. */
export function classifyFailure(error: unknown, context: FailureContext): CommissioningFailure {
  const names = errorNames(error);
  if (has(names, 'AlreadyCommissionedError', 'DeviceAlreadyCommissionedToThisFabricError')) {
    const existing = existingNodeIdOf(error);
    return { code: 'already_commissioned', ...(existing ? { existingNodeId: existing } : {}) };
  }
  if (context.cancelRequested && has(names, 'CommissioningCancelledError', 'AbortedError', 'CanceledError')) {
    return { code: 'cancelled' };
  }
  // A cancel ends the Bluetooth carrier (the plugin closes the relay or the reader session), so its error can surface
  // before the abort does: the person still cancelled.
  if (context.cancelRequested && context.bluetooth && has(names, ...CARRIER_ERRORS)) return { code: 'cancelled' };
  if (context.interrupted) return { code: 'interrupted' };
  // The deadline aborts the session, and the abort takes a Bluetooth carrier down (an aborted connect loses it, a closed
  // channel disconnects it): the loss that follows is not the cause.
  if (context.deadlineExpired) return { code: 'timeout' };
  if (context.bluetooth) {
    const failure = classifyBluetooth(names, context);
    if (failure) return failure;
  }
  if (context.attestationFailed || has(names, 'DeviceAttestationError')) {
    return { code: 'attestation_failed', attestationFindings: context.attestationFindings };
  }
  if (has(names, 'MaximumCommissionedFabricsReachedError')) return { code: 'fabric_full' };
  if (has(names, 'PasscodeMismatchError')) return { code: 'pase_failed' };
  if (has(names, 'CommissioningTimeoutError')) return { code: 'timeout' };
  if (has(names, 'AbortedError', 'CanceledError')) return { code: context.cancelRequested ? 'cancelled' : 'timeout' };
  if (context.step === null || context.step === 'discovering') {
    // A device seen on mDNS that went away before the first message ends as an aggregate of PeerCommunicationErrors.
    if (
      has(
        names,
        'DiscoveryError',
        'DiscoveryAggregateError',
        'PeerCommunicationError',
        'TimeoutError',
        'PairRetransmissionLimitReachedError',
        'NoResponseTimeoutError',
      )
    ) {
      return { code: 'device_not_found' };
    }
  }
  // Over Bluetooth the link is up at `connecting_ble`, so a device that stops answering there failed PASE (or is another
  // device than the code names). matter.js closes the channel itself then, which records no carrier reason.
  if (context.step === 'pase' || (context.step === 'connecting_ble' && has(names, ...PASE_TIMEOUTS))) {
    return { code: 'pase_failed' };
  }
  if (has(names, 'OperativeConnectionFailedError') || context.step === 'case') return { code: 'case_failed' };
  return { code: 'internal' };
}

/** The Bluetooth-only outcomes: the device's network, Wi-Fi, and the carrier. */
function classifyBluetooth(names: string[], context: FailureContext): CommissioningFailure | undefined {
  if (has(names, 'NetworkUnsupportedError')) return { code: 'network_unsupported' };
  if (has(names, 'WifiNetworkSetupFailedError')) return { code: 'wifi_failed' };
  const reason = context.carrierReason ?? reasonOf(names);
  if (has(names, 'CarrierUnavailableError') || (reason && (context.step === null || context.step === 'discovering'))) {
    return { code: 'carrier_unavailable', carrierReason: reason ?? 'carrier_error' };
  }
  if (context.step === 'connecting_ble' && reason && reason !== 'disconnected') {
    return { code: 'carrier_unavailable', carrierReason: reason };
  }
  // A refused PASE or attestation ends the session, and the link closes after it: the cause is not the link.
  if (has(names, 'PasscodeMismatchError', 'DeviceAttestationError') || context.attestationFailed) return undefined;
  const lostLink =
    reason !== undefined || has(names, 'BleDisconnectedError', 'BleChannelClosedError', 'GattCarrierError');
  if (lostLink && !AFTER_BLUETOOTH.has(context.step ?? '')) {
    return { code: 'ble_disconnected', ...(reason ? { carrierReason: reason } : {}) };
  }
  return undefined;
}

/** A carrier error without a recorded reason (it failed the connect before the loss was seen). */
const reasonOf = (names: string[]): CarrierReason | undefined =>
  names.includes('GattCarrierError') ? 'carrier_error' : undefined;
