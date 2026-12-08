// Test-only: the commissionable matter.js ServerNode the virtual devices of `virtual-devices.ts` and
// `virtual-lock-devices.ts` are built on. Excluded from the shipped build (tsconfig.app.json) like every module here.
import { Endpoint, Logger, LogLevel, ServerNode, VendorId } from '@matter/main';
import { NodeJsEnvironment } from '@matter/nodejs';
import { randomCommissioningCredentials, setupCodesFor, type SetupCodes } from './virtual-device';

export type Credentials = ReturnType<typeof randomCommissioningCredentials>;

/** The values of an endpoint's clusters, keyed by behavior ID: `{ fanControl: { percentCurrent: 40 } }`. */
export type ClusterValues = Record<string, Record<string, unknown>>;

export type VirtualNodeOptions = {
  storageDir: string;
  port: number;
  /** Fixed credentials, for a test that must know the code before the device is on the network. */
  fixed?: Credentials;
  /** Product name, node label and the storage ID of the node. */
  name: string;
  /** Serial number and unique ID. */
  serial: string;
  productId: number;
  /** The primary device type, for the commissioning advertisement. */
  deviceType: number;
};

/** A commissionable virtual device with one application endpoint (endpoint 1). */
export type VirtualNode = Credentials & {
  codes: SetupCodes;
  node: ServerNode;
  endpoint: Endpoint;
  storageDir: string;
  port: number;
  /** Changes attribute values as the device itself would; a commissioned controller sees them reported. */
  set(values: ClusterValues): Promise<void>;
  /** The current state of one behavior of the endpoint, such as `get('fanControl').fanMode`. */
  get(behavior: string): Record<string, unknown>;
  fabricIds(): string[];
  stop(): Promise<void>;
};

const TEST_VENDOR_ID = 0xfff1;

/**
 * Starts a commissionable ServerNode with its own storage and Matter port, and `endpoint` as endpoint 1. Starting it
 * again with the same `storageDir` restarts the same device: it keeps its fabrics and its event numbers.
 */
export async function startVirtualNode(options: VirtualNodeOptions, endpoint: Endpoint): Promise<VirtualNode> {
  Logger.level = LogLevel.ERROR;
  const { storageDir, port, name, serial } = options;
  const environment = NodeJsEnvironment();
  environment.vars.set('path.root', storageDir);
  environment.vars.set('storage.path', storageDir);
  environment.vars.set('runtime.signals', false);
  environment.vars.set('runtime.unhandlederrors', false);
  const credentials = options.fixed ?? randomCommissioningCredentials();
  const node = await ServerNode.create({
    environment,
    id: serial,
    network: { port },
    commissioning: credentials,
    productDescription: { deviceType: options.deviceType as never, name },
    basicInformation: {
      vendorName: 'Attraccess tests',
      vendorId: VendorId(TEST_VENDOR_ID),
      nodeLabel: name,
      productName: name,
      productLabel: name,
      productId: options.productId,
      serialNumber: serial,
      uniqueId: serial,
      hardwareVersion: 1,
      hardwareVersionString: '1',
      softwareVersion: 1,
      softwareVersionString: '1',
    },
  });
  try {
    await node.add(endpoint);
    await node.start();
  } catch (error) {
    await node.close().catch(() => undefined);
    throw error;
  }
  return {
    ...credentials,
    codes: setupCodesFor(credentials),
    node,
    endpoint,
    storageDir,
    port,
    set: async (values) => {
      await endpoint.set(values as never);
    },
    get: (behavior) => (endpoint.state as unknown as ClusterValues)[behavior],
    fabricIds: () => Object.values(node.state.operationalCredentials.fabrics).map((fabric) => String(fabric.fabricId)),
    stop: () => node.close(),
  };
}
