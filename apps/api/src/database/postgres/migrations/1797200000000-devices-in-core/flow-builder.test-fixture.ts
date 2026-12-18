// Short ways to write old flows in tests.
import type { CustomDeviceDefinition } from './types';
import { convertFlows, type FlowResult, type World } from './convert-flows';
import type { Data, Flow, FlowEdge, FlowNode } from './flows';

export const node = (id: string, type: string, data: Data = {}): FlowNode => ({ id, type, data });

/** `a>b`, or `a:failure>b` from another output. */
export function edges(...written: string[]): FlowEdge[] {
  return written.map((text) => {
    const [from, target] = text.split('>');
    const [source, sourceHandle = 'output'] = from.split(':');
    return { id: text, source, sourceHandle, target, targetHandle: 'input' };
  });
}

/** Nodes one after another. */
export const chain = (nodes: readonly FlowNode[]): FlowEdge[] =>
  edges(...nodes.slice(1).map(({ id }, index) => `${nodes[index].id}>${id}`));

export const flow = (nodes: FlowNode[], own: Partial<Flow> = {}): Flow => ({
  id: 1,
  name: 'Main flow',
  resourceId: 1,
  nodes,
  edges: chain(nodes),
  ...own,
});

export interface Converted {
  flows: FlowResult[];
  devices: { id: string; name: string; definition: CustomDeviceDefinition }[];
}

export function convert(flows: Flow[], world: Partial<World> = {}): Converted {
  const conversion = convertFlows({
    flows,
    resourceNames: new Map([
      [1, 'Laser'],
      [2, 'Printer'],
      [3, 'Laser'],
    ]),
    servers: new Set([1, 2]),
    pcs: new Set([5]),
    ...world,
  });
  return { flows: conversion.flows, devices: conversion.devices((value) => value) };
}

/** Converts one flow that has no problems. */
export function convertOne(nodes: FlowNode[], own: Partial<Flow> = {}) {
  const { flows, devices } = convert([flow(nodes, own)]);
  expect(flows[0].problems).toEqual([]);
  return {
    flow: { nodes: flows[0].nodes, edges: flows[0].old.edges },
    data: (id: string) => flows[0].nodes.find((found) => found.id === id)?.data ?? {},
    devices,
    /** The first device; flows of one kind and one server have only this one. */
    definition: devices[0]?.definition,
  };
}

export const problemsOf = (nodes: FlowNode[], own: Partial<Flow> = {}) => convert([flow(nodes, own)]).flows[0].problems;
