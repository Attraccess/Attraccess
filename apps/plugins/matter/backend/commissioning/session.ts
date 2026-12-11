// The in-memory commissioning session of the plugin and its REST view. Sessions hold no secret: the setup code goes to
// the sidecar in the request that starts the session and is never kept (ATT-1002 decisions 7 and 17).
import type { CommissioningSession } from '@attraccess/matter-contract';
import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import type { EndpointView } from '../../shared/devices';

export type SessionState = 'pending' | 'running' | 'succeeded' | 'failed' | 'interrupted';
export type SidecarStep = NonNullable<CommissioningSession['step']>;
export type FailureCode = NonNullable<CommissioningSession['failure']>['code'];

export type SessionFailure = {
  code: FailureCode;
  attestationFindings?: string[];
  /** The node the device already is in the fabric. */
  existingNodeId?: string;
  /** Bluetooth only: why the carrier (browser or reader) could not reach or lost the device. A cause, never data. */
  carrierReason?: NonNullable<CommissioningSession['failure']>['carrierReason'];
};

/**
 * What the naming step shows of each part: what it is and can do (its device types, primary and matched profiles), its
 * current name and whether it can be written. `label` is the name it shows (NodeLabel, else a Fixed or User Label);
 * `nodeLabel` is the bridged NodeLabel alone, the name the naming step writes.
 */
export type SessionEndpoint = Pick<
  EndpointView,
  'endpointId' | 'parentEndpointId' | 'deviceTypes' | 'profile' | 'profiles' | 'label' | 'labelWritable'
> & { nodeLabel: string | null };

export type Session = {
  id: string;
  userId: number;
  principal: PluginAuditPrincipal;
  state: SessionState;
  step: SidecarStep | null;
  failure: SessionFailure | null;
  attestation: CommissioningSession['attestation'];
  overrideRequested: boolean;
  overrideAvailable: boolean;
  nodeId: string | null;
  /** The device's own name and whether it can be written. */
  nodeLabel: string | null;
  labelWritable: boolean;
  endpoints: SessionEndpoint[];
  finished: boolean;
  /** Set while the naming step writes, so a second request cannot write and audit it again. */
  finishing: boolean;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  sidecarSessionId: string;
  /** The sidecar run the session started in; another one later means the sidecar restarted. */
  streamInstanceId: string | null;
  /** Set once the terminal outcome is being handled, so it is handled once. */
  settling: boolean;
  /** Polls in a row that could not reach the sidecar. */
  unreachable: number;
  /** Set for a Bluetooth session: how it was carried, and the browser relay the tab must subscribe to. */
  bluetooth?: { carrier: 'browser' | 'reader'; relayId: string | null };
};

export const isActive = (session: Session): boolean => session.state === 'pending' || session.state === 'running';

/** The REST view of a session (`CommissioningSessionView` of the API spec). */
export function sessionView(session: Session) {
  const succeeded = session.state === 'succeeded';
  return {
    id: session.id,
    state: session.state,
    step: session.step,
    failure: session.failure,
    attestation: session.attestation,
    overrideAvailable: session.overrideAvailable,
    nodeId: session.nodeId,
    nodeLabel: session.nodeLabel,
    labelWritable: session.labelWritable,
    endpoints: succeeded ? session.endpoints : [],
    finished: session.finished,
    startedAt: session.startedAt,
    updatedAt: session.updatedAt,
    finishedAt: session.finishedAt,
    ...(session.bluetooth ? { bluetooth: session.bluetooth } : {}),
  };
}
export type SessionView = ReturnType<typeof sessionView>;
