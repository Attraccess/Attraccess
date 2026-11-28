const NAMESPACE = 'spBv1.0';

export type SparkplugNodeMessage = 'NBIRTH' | 'NDEATH' | 'NDATA' | 'NCMD';
export type SparkplugDeviceMessage = 'DBIRTH' | 'DDEATH' | 'DDATA';

export interface SparkplugAddress {
  groupId: string;
  edgeNodeId: string;
}

export const nodeTopic = ({ groupId, edgeNodeId }: SparkplugAddress, type: SparkplugNodeMessage): string =>
  `${NAMESPACE}/${groupId}/${type}/${edgeNodeId}`;

export const deviceTopic = (
  { groupId, edgeNodeId }: SparkplugAddress,
  type: SparkplugDeviceMessage,
  deviceId: string,
): string => `${NAMESPACE}/${groupId}/${type}/${edgeNodeId}/${deviceId}`;

export const deviceCommandFilter = ({ groupId, edgeNodeId }: SparkplugAddress): string =>
  `${NAMESPACE}/${groupId}/DCMD/${edgeNodeId}/+`;

/** Sparkplug 3.0 host state: JSON `{ online, timestamp }`. */
export const hostStateTopic = (hostId: string): string => `${NAMESPACE}/STATE/${hostId}`;
/** Sparkplug 2.2 host state: `ONLINE` or `OFFLINE`. */
export const legacyHostStateTopic = (hostId: string): string => `STATE/${hostId}`;
