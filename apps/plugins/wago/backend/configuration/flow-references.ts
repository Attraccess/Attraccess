import { type PluginContext } from '@attraccess/plugins-backend-sdk';
import type { WagoConfigurationSnapshot } from './model';
import { configurationImpacts } from './editor';
import { commandActionError } from '../../channel-behavior';

const FAILING_COMMANDS_MESSAGE = "This channel's command nodes will fail until they are corrected.";

export async function configurationFlowImpacts(
  context: PluginContext,
  controllerId: number,
  previous: WagoConfigurationSnapshot | null,
  current: WagoConfigurationSnapshot,
) {
  const impacts = configurationImpacts(previous, current);
  const affected = new Set(impacts.map((impact) => impact.channelId));
  // A changed guard or feedback input also changes the behavior of its consumers.
  for (const channel of previous?.logicalChannels ?? []) {
    if (
      !affected.has(channel.id) &&
      ((channel.guard && affected.has(channel.guard.channelId)) ||
        (channel.feedback && affected.has(channel.feedback.channelId)))
    ) {
      affected.add(channel.id);
      impacts.push({ channelId: channel.id, message: 'An input used by this channel as a guard or feedback changed.' });
    }
  }
  const nodes = await context.hostData.flows.findNodes({
    typePrefix: 'plugin.wago.',
    dataEquals: { controllerId },
  });
  // Command nodes follow their channel through any change that leaves it able to run their operation. Every base
  // message and its suffixed form are keys in frontend/src/server-messages.de.json.
  for (const impact of impacts) {
    const next = current.logicalChannels.find((item) => item.id === impact.channelId);
    const failing = nodes.some(
      (node) =>
        String(node.type) === 'plugin.wago.command' &&
        node.data?.channelId === impact.channelId &&
        commandActionError(next, node.data.action) !== null,
    );
    if (failing) impact.message += ` ${FAILING_COMMANDS_MESSAGE}`;
  }
  return impacts.map((impact) => ({
    ...impact,
    references: nodes
      .filter((node) => node.data?.channelId === impact.channelId)
      .map((node) => ({
        resourceId: node.resourceId ?? null,
        flowId: node.flowId ?? null,
        flowName: node.flowId != null ? node.flowName : null,
        nodeId: node.id,
        nodeType: node.type,
      })),
  }));
}
