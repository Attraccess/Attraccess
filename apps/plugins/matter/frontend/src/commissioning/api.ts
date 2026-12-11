// The commissioning REST API (`/api/matter/commissioning`). Setup codes travel only in POST bodies, and are never part
// of a URL, a query or a cache key. Types mirror the backend views. Removal and sharing live in devices/api.ts.
import type { EndpointView } from '../../../shared/devices';
import { matterRequest } from '../matterApi';
import type { BleCarrier, BluetoothStartRequest, CarrierReason } from './bluetooth/bluetoothApi';

export const SESSION_STEPS = [
  'discovering',
  'connecting_ble',
  'pase',
  'reading_device',
  'attestation',
  'adding_fabric',
  'network_setup',
  'case',
  'interrogating',
  'completed',
] as const;
export type SessionStep = (typeof SESSION_STEPS)[number];
export type SessionState = 'pending' | 'running' | 'succeeded' | 'failed' | 'interrupted';
export interface SessionFailure {
  code: string;
  attestationFindings?: string[];
  /** The node the device already is in the fabric. */
  existingNodeId?: string;
  /** Bluetooth: why the browser or reader could not reach or lost the device. */
  carrierReason?: CarrierReason;
}

/**
 * A part (endpoint) of the new device, with its name and whether it can be written. `label` is the name it shows (its
 * NodeLabel, else a Fixed or User Label); `nodeLabel` is the NodeLabel alone, the name the naming step writes.
 */
export type SessionEndpoint = Pick<
  EndpointView,
  'endpointId' | 'parentEndpointId' | 'deviceTypes' | 'profile' | 'profiles' | 'label' | 'labelWritable'
> & { nodeLabel: string | null };

export interface CommissioningSessionView {
  id: string;
  state: SessionState;
  step: SessionStep | null;
  failure: SessionFailure | null;
  attestation: { status: 'verified' | 'failed' | 'overridden'; findings: string[] } | null;
  overrideAvailable: boolean;
  nodeId: string | null;
  /** The device's own name (endpoint 0) and whether it can be written. */
  nodeLabel: string | null;
  labelWritable: boolean;
  endpoints: SessionEndpoint[];
  finished: boolean;
  /** A Bluetooth session: its carrier, and the relay this tab carries for the browser path. */
  bluetooth?: { carrier: BleCarrier; relayId: string | null };
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export const isActive = (session: Pick<CommissioningSessionView, 'state'>): boolean =>
  session.state === 'pending' || session.state === 'running';

export interface StartRequest {
  setupCode: string;
  attestationOverride?: { confirmed: true };
  /** Commission over Bluetooth. Holds the Wi-Fi credentials: this request only, never stored. */
  bluetooth?: BluetoothStartRequest;
}
/** Names to write as NodeLabel: `label` is the device itself, `endpoints` the parts. Empty skips. */
export interface FinishRequest {
  label?: string;
  endpoints?: { endpointId: number; label: string }[];
}

const call = matterRequest;
const session = (id: string) => `/commissioning/sessions/${encodeURIComponent(id)}`;

export const startCommissioning = (request: StartRequest) =>
  call<CommissioningSessionView>('POST', '/commissioning/sessions', request);
export const getCurrentSession = () => call<CommissioningSessionView | null>('GET', '/commissioning/sessions/current');
export const getSession = (id: string) => call<CommissioningSessionView>('GET', session(id));
export const cancelSession = (id: string) => call<CommissioningSessionView>('DELETE', session(id));
export const finishSession = (id: string, request: FinishRequest) =>
  call<CommissioningSessionView>('POST', `${session(id)}/finish`, request);
