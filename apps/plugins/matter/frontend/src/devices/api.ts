// The device REST API (`/api/matter/nodes`). Everything is read live from the sidecar; devices are addressed by node ID
// and endpoint number. The shapes are the shared ones of the backend.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import { matterRequest } from '../matterApi';
import type {
  DeviceOverviewView,
  EndpointStateView,
  HistoryPageView,
  NodeDetailView,
  NodeListView,
} from '../../../shared/devices';

export type {
  AlarmOverviewRow,
  BatteryOverviewRow,
  DeviceIdentity,
  DeviceOverviewView,
  EndpointStateView,
  EndpointView,
  HealthState,
  HistoryEntryView,
  HistoryPageView,
  NodeAdministrator,
  NodeDetailView,
  NodeHealthView,
  NodeListView,
  NodeSummaryView,
  StateEntryView,
} from '../../../shared/devices';
export { HEALTH_STATES } from '../../../shared/devices';
// The profile catalogue is shared with the backend (`shared/profiles`: plain data, no dependencies).
export type {
  CapabilityState,
  CapabilityValueState,
  MatchedProfileView,
  PrimaryProfile,
} from '../../../shared/profiles';

const nodePath = (nodeId: string) => `/nodes/${encodeURIComponent(nodeId)}`;
export const endpointPath = (nodeId: string, endpointId: number) => `${nodePath(nodeId)}/endpoints/${endpointId}`;

export const listNodes = () => matterRequest<NodeListView>('GET', '/nodes');
/** Every battery (lowest first) and every active alarm of the fabric. */
export const getOverview = () => matterRequest<DeviceOverviewView>('GET', '/overview');
export const getNode = (nodeId: string) => matterRequest<NodeDetailView>('GET', nodePath(nodeId));
export const getNodeHistory = (nodeId: string, cursor?: string) =>
  matterRequest<HistoryPageView>(
    'GET',
    `${nodePath(nodeId)}/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
export const getEndpointState = (nodeId: string, endpointId: number) =>
  matterRequest<EndpointStateView>('GET', `${endpointPath(nodeId, endpointId)}/state`);

/** A flow that uses a device, as Attraccess lists it. */
export interface FlowUsingDevice {
  id: number;
  name: string;
  /** The resource the flow belongs to; null for a global flow. */
  resourceName: string | null;
}

const hostApiClient = createPluginApiClient('/api');
export const getFlowsUsingDevice = async (nodeId: string): Promise<FlowUsingDevice[]> =>
  (await hostApiClient.request<{ flows: FlowUsingDevice[] }>(`/devices/matter/${encodeURIComponent(nodeId)}/flows`))
    .flows;

/** Writes the device's own name (NodeLabel); endpoint 0 is the device itself, empty text clears it. */
export const writeLabel = (nodeId: string, endpointId: number, label: string) =>
  matterRequest<{ nodeId: string; endpointId: number; label: string }>('PUT', `${nodePath(nodeId)}/label`, {
    endpointId,
    label,
  });

/** The sharing codes come back once in the response body and are never part of a URL or a cache. */
export interface ShareWindow {
  manualCode: string;
  qrCode: string;
  expiresAt: string;
}
export const removeFromFabric = (nodeId: string, mode: 'normal' | 'force') =>
  matterRequest<{ nodeId: string; result: 'removed_from_fabric' | 'forgotten' }>('POST', `${nodePath(nodeId)}/remove`, {
    mode,
    confirm: true,
  });
export const openShareWindow = (nodeId: string, timeoutSec?: number) =>
  matterRequest<ShareWindow>('POST', `${nodePath(nodeId)}/share`, timeoutSec === undefined ? {} : { timeoutSec });
export const closeShareWindow = (nodeId: string) =>
  matterRequest<{ closed: boolean }>('DELETE', `${nodePath(nodeId)}/share`);
