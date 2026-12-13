import { CUSTOM_DEVICE_PROVIDER, type CustomDeviceDefinition } from '@attraccess/application-models';
import type { CustomDeviceDto } from '@attraccess/react-query-client';
import { useMemo } from 'react';
import { isPublishableTopic, isValidTopicFilter, type TopicSuggestions } from '../../../../mqtt/explorer/topics';

interface EditorNode {
  type?: string;
  data?: unknown;
}

export interface MqttNodeUse {
  serverId: number;
  topic: string;
}

const isTemplated = (topic: string) => topic.includes('{{') || topic.includes('{%');

/** The self-defined devices of the editor's nodes, once per node that uses them. */
export function readCustomDeviceIds(nodes: readonly EditorNode[]): string[] {
  return nodes.flatMap(({ type, data }) => {
    const { provider, deviceId } = (data ?? {}) as { provider?: unknown; deviceId?: unknown };
    const isOne = type?.includes('.device.') && provider === CUSTOM_DEVICE_PROVIDER && typeof deviceId === 'string';
    return isOne && deviceId !== '' ? [deviceId as string] : [];
  });
}

/** Every topic a device listens or sends to, with its server. */
export function mqttUsesOf({ connections, availability, states, events, actions }: CustomDeviceDefinition) {
  const servers = new Map(connections.flatMap((entry) => (entry.kind === 'mqtt' ? [[entry.id, entry.serverId]] : [])));
  const topics = [
    ...(availability ? [availability] : []),
    ...states.flatMap(({ source }) => (source.kind === 'mqtt' ? [source] : [])),
    ...events,
    ...actions.flatMap(({ request }) => {
      if (request.kind !== 'mqtt') return [];
      return request.reply ? [request, { ...request, topic: request.reply.topic }] : [request];
    }),
  ];
  return topics.flatMap(({ connectionId, topic }): MqttNodeUse[] => {
    const serverId = servers.get(connectionId);
    return serverId === undefined ? [] : [{ serverId, topic: topic.trim() }];
  });
}

/**
 * The MQTT topics of the self-defined devices the editor's nodes use, as an array that keeps its identity until a node
 * uses another device. The editor hands out new nodes on every drag frame; the explorer only cares about these.
 */
export function useMqttNodeUses(
  nodes: readonly EditorNode[],
  devices: readonly Pick<CustomDeviceDto, 'id' | 'definition'>[] | undefined,
): readonly MqttNodeUse[] {
  const signature = readCustomDeviceIds(nodes).join('\n');
  return useMemo(() => {
    const uses = new Map(
      (devices ?? []).map((device) => [device.id, mqttUsesOf(device.definition as CustomDeviceDefinition)]),
    );
    return signature.split('\n').flatMap((id) => uses.get(id) ?? []);
  }, [signature, devices]);
}

/**
 * Whether the editor holds the flow's nodes. The editor copies them out of the loaded flow in an effect, so
 * the first render after the load still has none; a failed load never gets any, so it counts as settled.
 */
export function editorHoldsFlowNodes(flow: {
  isError: boolean;
  savedNodes: readonly unknown[] | undefined;
  editorNodeCount: number;
}): boolean {
  if (flow.savedNodes) return flow.editorNodeCount > 0 || flow.savedNodes.length === 0;
  return flow.isError;
}

/** The server most used by the flow's devices among the existing servers, else the first by name. */
export function pickDefaultServerId(
  uses: readonly MqttNodeUse[],
  servers: readonly { id: number; name: string }[],
): number | null {
  if (servers.length === 0) return null;
  const counts = new Map<number, number>();
  for (const use of uses) counts.set(use.serverId, (counts.get(use.serverId) ?? 0) + 1);
  let best: number | null = null;
  for (const server of servers) {
    const count = counts.get(server.id) ?? 0;
    if (count > 0 && (best === null || count > (counts.get(best) ?? 0))) best = server.id;
  }
  if (best !== null) return best;
  return [...servers].sort((a, b) => a.name.localeCompare(b.name))[0].id;
}

/** Concrete topics of the flow's devices on this server, as filters to watch and as topics to publish to. */
export function suggestTopics(uses: readonly MqttNodeUse[], serverId: number): TopicSuggestions {
  const topics = uses
    .filter((use) => use.serverId === serverId && use.topic !== '' && !isTemplated(use.topic))
    .map((use) => use.topic);
  return {
    filters: [...new Set(topics.filter(isValidTopicFilter))],
    topics: [...new Set(topics.filter(isPublishableTopic))],
  };
}
