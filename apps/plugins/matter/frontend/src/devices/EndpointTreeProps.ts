import type { EndpointStateResponse, Metadata } from './api';

/** Present only when the user may send direct commands to this device. */
export interface TestControlsAccess {
  /** The page's controls are unlocked. */
  unlocked: boolean;
}

/** What every endpoint card in a node's tree shares. */
export interface EndpointCardOptions {
  /** The node's name: a bridged endpoint sits behind it. */
  bridgeName: string;
  /** Endpoint names are editable (manage, claimed device). */
  canEdit: boolean;
  /** State may be read (`matter.devices.read`). */
  canRead: boolean;
  testControls: TestControlsAccess | null;
  /** The flow usage of each endpoint is shown; not for a device that is not usable yet. */
  showFlowUsage: boolean;
  onRename: (endpointRef: string, changes: Partial<Metadata>) => Promise<unknown>;
  /** Each card reports the state it loaded, so Diagnostics shows its provenance without loading it again. */
  onStateLoaded: (endpointRef: string, state: EndpointStateResponse) => void;
  /** The node has this one endpoint only: even a utility part then gets its rename form. */
  soleEndpoint?: boolean;
}
