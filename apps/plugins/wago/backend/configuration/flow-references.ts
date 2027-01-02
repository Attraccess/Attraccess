import { type PluginContext } from '@attraccess/plugins-backend-sdk';
import type { WagoConfigurationSnapshot } from './model';
import { commandActionError } from '../../channel-behavior';
import { findWagoFlowNodes } from '../devices/flow-nodes';

export interface ConfigurationImpact {
  channelId: string;
  /** `changed`: a command node of a flow can no longer run on this channel. */
  change: 'removed' | 'disabled' | 'changed';
  /** The flows that break, each one once. */
  flows: Array<{ resourceId: number | null; flowId: number | null; flowName: string | null }>;
}

/** The channels whose change would break a saved flow. Anything no flow depends on is not reported. */
export async function configurationFlowImpacts(
  context: PluginContext,
  controllerId: number,
  previous: WagoConfigurationSnapshot | null,
  current: WagoConfigurationSnapshot,
): Promise<ConfigurationImpact[]> {
  if (!previous) return [];
  const nodes = await findWagoFlowNodes(context, { controllerId });
  return previous.logicalChannels.flatMap((channel): ConfigurationImpact[] => {
    const next = current.logicalChannels.find((item) => item.id === channel.id);
    const change = !next ? 'removed' : next.enabled === false && channel.enabled !== false ? 'disabled' : 'changed';
    const broken = nodes.filter(
      (node) =>
        node.channelIds.includes(channel.id) &&
        (change !== 'changed' ||
          (node.control &&
            commandActionError(channel, node.action) === null &&
            commandActionError(next, node.action) !== null)),
    );
    if (!broken.length) return [];
    const flows = new Map(
      broken.map(({ resourceId, flowId, flowName }) => [
        JSON.stringify([resourceId ?? null, flowId ?? null]),
        { resourceId: resourceId ?? null, flowId: flowId ?? null, flowName: flowName ?? null },
      ]),
    );
    return [{ channelId: channel.id, change, flows: [...flows.values()] }];
  });
}
