// Why a Shelly control node failed. The host turns a thrown error into the node's failure behaviour (fail the flow,
// take the failure output or log and continue); the reason picks the failure kind shown in the flow log.
import type { PluginFlowFailureKind } from '@attraccess/plugins-backend-sdk';

export type ControlFailureReason =
  | 'not-configured'
  | 'device-deleted'
  | 'generation-unknown'
  | 'unreachable'
  | 'timeout'
  | 'password-missing'
  | 'password-rejected'
  | 'no-such-component'
  | 'device-error';

const KINDS: Record<ControlFailureReason, PluginFlowFailureKind> = {
  'not-configured': 'node-failure',
  'device-deleted': 'node-failure',
  'generation-unknown': 'node-failure',
  unreachable: 'transport-dispatch',
  // The request went out but no answer came in time: the device may have acted on it.
  timeout: 'acknowledgement-timeout',
  'password-missing': 'controller-rejection',
  'password-rejected': 'controller-rejection',
  'no-such-component': 'controller-rejection',
  'device-error': 'controller-rejection',
};

export class ShellyControlError extends Error {
  constructor(
    readonly reason: ControlFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'ShellyControlError';
  }

  get failureKind(): PluginFlowFailureKind {
    return KINDS[this.reason];
  }
}
