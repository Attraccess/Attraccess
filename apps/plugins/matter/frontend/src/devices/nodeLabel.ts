import type { DeviceIdentity, NodeSummaryView } from './api';

type Labelled = Pick<NodeSummaryView, 'nodeLabel' | 'identity' | 'nodeId'>;

/** The device's own name (NodeLabel), else product name and node ID, else the node ID alone. */
export function nodeName(node: Labelled, fallback: (nodeId: string) => string): string {
  if (node.nodeLabel) return node.nodeLabel;
  const { productName } = node.identity;
  return productName ? `${productName} (${node.nodeId})` : fallback(node.nodeId);
}

/** `1.0.3` (the sidecar's string), else the numeric version; null when the device reported none. */
export function softwareLabel(
  identity: Pick<DeviceIdentity, 'softwareVersionString' | 'softwareVersion'>,
): string | null {
  if (identity.softwareVersionString) return identity.softwareVersionString;
  return identity.softwareVersion === null ? null : String(identity.softwareVersion);
}
