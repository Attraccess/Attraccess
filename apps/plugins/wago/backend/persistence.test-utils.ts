import type {
  PluginFlowNodeQuery,
  PluginFlowNodeReference,
  PluginHostDataContext,
} from '@attraccess/plugins-backend-sdk';

const unavailable = (name: string) => () => {
  throw new Error(`${name} is not faked by this test`);
};

/**
 * Host data whose flow lookup answers from the given function, narrowed to the type asked for as the host does;
 * everything else fails loudly.
 */
export function hostDataWithFlows(
  findNodes: (query: PluginFlowNodeQuery) => PluginFlowNodeReference[] | Promise<PluginFlowNodeReference[]>,
): PluginHostDataContext {
  return {
    resources: new Proxy({}, { get: (_, name) => unavailable(`hostData.resources.${String(name)}`) }) as never,
    users: new Proxy({}, { get: (_, name) => unavailable(`hostData.users.${String(name)}`) }) as never,
    settings: new Proxy({}, { get: (_, name) => unavailable(`hostData.settings.${String(name)}`) }) as never,
    flows: {
      findNodes: async (query) =>
        (await findNodes(query)).filter(({ type }) => query.type === undefined || type === query.type),
    },
  };
}

/** A flow node as the host lookup returns it. */
export function flowNode(overrides: Partial<PluginFlowNodeReference> & Pick<PluginFlowNodeReference, 'id'>) {
  return {
    type: 'output.device.control',
    resourceId: null,
    resourceName: null,
    flowId: null,
    flowName: null,
    data: {},
    ...overrides,
  } as PluginFlowNodeReference;
}

/** A node that commands channels of a controller. */
export const controlNode = (
  id: string,
  { controllerId = 1, ...data }: { controllerId?: number; parts: string[]; action?: string },
  owner: Partial<PluginFlowNodeReference> = {},
) => flowNode({ id, data: { provider: 'wago', deviceId: String(controllerId), ...data }, ...owner });

/** A node that reads one channel of a controller. */
export const readNode = (
  id: string,
  { controllerId = 1, ...data }: { controllerId?: number; part: string; state?: string },
  owner: Partial<PluginFlowNodeReference> = {},
) =>
  flowNode({
    id,
    type: 'processing.device.read-state',
    data: { provider: 'wago', deviceId: String(controllerId), ...data },
    ...owner,
  });
