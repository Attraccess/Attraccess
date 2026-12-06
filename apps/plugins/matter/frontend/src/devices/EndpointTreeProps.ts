import type { EndpointStateView } from './api';

/** Present only when the user may send direct commands to this device. */
export interface TestControlsAccess {
  /** The page's controls are unlocked. */
  unlocked: boolean;
}

/** What every endpoint card in a node's tree shares. */
export interface EndpointCardOptions {
  /** The node the endpoints belong to. */
  nodeId: string;
  /** The node's name: a bridged endpoint sits behind it. */
  bridgeName: string;
  /** Names that the device lets be written are editable (manage). */
  canEdit: boolean;
  /** State may be read (`matter.devices.read`). */
  canRead: boolean;
  testControls: TestControlsAccess | null;
  /** Reloads the node after a name was written. */
  onRenamed: () => Promise<unknown>;
  /** Each card reports the state it loaded, so Diagnostics shows its provenance without loading it again. */
  onStateLoaded: (endpointId: number, state: EndpointStateView) => void;
}
