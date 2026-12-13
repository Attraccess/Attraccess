import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CustomDeviceDefinition } from '@attraccess/application-models';
import {
  editorHoldsFlowNodes,
  mqttUsesOf,
  pickDefaultServerId,
  readCustomDeviceIds,
  suggestTopics,
  useMqttNodeUses,
} from './mqttNodes';
import { EMPTY_DEFINITION } from './topicDefinition';

const definition = (changes: Partial<CustomDeviceDefinition>): CustomDeviceDefinition => ({
  ...EMPTY_DEFINITION,
  connections: [
    { id: 'main', kind: 'mqtt', serverId: 1 },
    { id: 'other', kind: 'mqtt', serverId: 2 },
  ],
  ...changes,
});
const event = (topic: string, connectionId = 'main') => ({
  key: 'e',
  name: 'E',
  connectionId,
  topic,
  qos: null,
  includeRetained: false,
  match: null,
});
const state = (topic: string): CustomDeviceDefinition['states'][number] => ({
  key: 's',
  name: 'S',
  source: { kind: 'mqtt', connectionId: 'main', topic, qos: null, staleAfterMinutes: null },
  path: null,
  type: 'number',
  unit: null,
  factor: null,
  onValue: null,
  offValue: null,
  options: [],
  cumulative: false,
});
const node = (deviceId: unknown, provider = 'custom') => ({
  type: 'input.device.event',
  data: { provider, deviceId },
});
const servers = [
  { id: 1, name: 'Zulu' },
  { id: 2, name: 'Alpha' },
  { id: 3, name: 'Mid' },
];

describe('readCustomDeviceIds', () => {
  it('names the self-defined devices of device nodes and ignores everything else', () => {
    expect(
      readCustomDeviceIds([
        node('a'),
        node('b', 'shelly'),
        node(''),
        node(7),
        node('a'),
        { type: 'processing.if', data: { provider: 'custom', deviceId: 'x' } },
        { type: 'output.device.control' },
      ]),
    ).toEqual(['a', 'a']);
  });
});

describe('mqttUsesOf', () => {
  it('lists the topics of states, events, actions, replies and the availability with their server', () => {
    const uses = mqttUsesOf(
      definition({
        availability: { connectionId: 'other', topic: 'lamp/online', path: null, online: '1', offline: '0' },
        states: [
          state(' lamp/power '),
          {
            ...state('x'),
            source: {
              kind: 'http',
              connectionId: null,
              method: 'GET',
              path: '',
              headers: [],
              body: '',
              pollSeconds: 30,
            },
          },
        ],
        events: [event('lamp/+/pressed'), event('gone', 'no-such-connection')],
        actions: [
          {
            key: 'a',
            name: 'A',
            arguments: [],
            waitForAnswer: true,
            timeoutSeconds: 30,
            request: {
              kind: 'mqtt',
              connectionId: 'main',
              topic: 'lamp/set',
              payload: '',
              qos: null,
              retain: null,
              reply: { topic: 'lamp/reply', timeoutSeconds: 10 },
            },
          },
        ],
      }),
    );
    expect(uses).toEqual([
      { serverId: 2, topic: 'lamp/online' },
      { serverId: 1, topic: 'lamp/power' },
      { serverId: 1, topic: 'lamp/+/pressed' },
      { serverId: 1, topic: 'lamp/set' },
      { serverId: 1, topic: 'lamp/reply' },
    ]);
  });
});

describe('useMqttNodeUses', () => {
  const devices = [
    { id: 'a', definition: definition({ events: [event('a')] }) },
    { id: 'b', definition: definition({ events: [event('b')] }) },
  ];
  const placed = (x: number, deviceId = 'a') => [
    { ...node(deviceId), position: { x, y: 0 } },
    { type: 'processing.if', position: { x, y: 10 }, data: { anything: x } },
  ];

  it('keeps its identity while only positions and other nodes change, as on every drag frame', () => {
    const { result, rerender } = renderHook(({ nodes }) => useMqttNodeUses(nodes, devices), {
      initialProps: { nodes: placed(0) },
    });
    const first = result.current;
    expect(first).toEqual([{ serverId: 1, topic: 'a' }]);
    rerender({ nodes: placed(50) });
    expect(result.current).toBe(first);

    rerender({ nodes: placed(50, 'b') });
    expect(result.current).toEqual([{ serverId: 1, topic: 'b' }]);
  });

  it('has no topics until the devices are loaded', () => {
    expect(renderHook(() => useMqttNodeUses(placed(0), undefined)).result.current).toEqual([]);
  });
});

describe('pickDefaultServerId', () => {
  const use = (serverId: number) => ({ serverId, topic: 't' });

  it('picks the server most used by the devices of the flow', () => {
    expect(pickDefaultServerId([use(3), use(1), use(3)], servers)).toBe(3);
  });

  it('falls back to the first server by name, also when the used one no longer exists', () => {
    expect(pickDefaultServerId([], servers)).toBe(2);
    expect(pickDefaultServerId([use(99)], servers)).toBe(2);
  });

  it('has no default without servers', () => {
    expect(pickDefaultServerId([use(1)], [])).toBeNull();
  });
});

describe('suggestTopics', () => {
  const uses = [
    ...['door/+/state', 'lamp/set', 'lamp/set', 'lamp/#', 'machine/{{resource.id}}/set', 'bad/#/filter', ''].map(
      (topic) => ({ serverId: 1, topic }),
    ),
    { serverId: 2, topic: 'other/server' },
  ];

  it('offers valid filters for watching and wildcard-free topics for publishing, from this server only', () => {
    expect(suggestTopics(uses, 1)).toEqual({ filters: ['door/+/state', 'lamp/set', 'lamp/#'], topics: ['lamp/set'] });
    expect(suggestTopics(uses, 2)).toEqual({ filters: ['other/server'], topics: ['other/server'] });
    expect(suggestTopics(uses, 3)).toEqual({ filters: [], topics: [] });
  });
});

describe('editorHoldsFlowNodes', () => {
  it('is not ready while the flow loads or before the editor has copied its nodes', () => {
    expect(editorHoldsFlowNodes({ isError: false, savedNodes: undefined, editorNodeCount: 0 })).toBe(false);
    expect(editorHoldsFlowNodes({ isError: false, savedNodes: [{}, {}], editorNodeCount: 0 })).toBe(false);
  });

  it('is ready once the editor holds the nodes, for an empty flow, and after a failed load', () => {
    expect(editorHoldsFlowNodes({ isError: false, savedNodes: [{}, {}], editorNodeCount: 2 })).toBe(true);
    expect(editorHoldsFlowNodes({ isError: false, savedNodes: [], editorNodeCount: 0 })).toBe(true);
    expect(editorHoldsFlowNodes({ isError: true, savedNodes: undefined, editorNodeCount: 0 })).toBe(true);
  });
});
