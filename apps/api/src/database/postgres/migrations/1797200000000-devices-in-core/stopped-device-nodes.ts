// What a stopped flow uses of devices. Its nodes are gone, so this is all the Devices page can know of it.
import type { StoppedDeviceNode } from '@attraccess/application-models';
import type { FlowNode } from './flows';

/** The settings that name a device and what is used of it. Texts stay out: they may hold login data. */
const REFERENCES = ['provider', 'deviceId', 'part', 'parts', 'waitFor', 'event', 'action', 'label'];

/** `nodes`: as they were converted. One that could not be converted names no device. */
export const deviceNodesOf = (nodes: readonly FlowNode[]): StoppedDeviceNode[] =>
  nodes
    .filter(({ type }) => type.includes('.device.'))
    .map(({ id, type, data }) => ({
      nodeId: id,
      type,
      data: Object.fromEntries(REFERENCES.filter((key) => key in data).map((key) => [key, data[key]])),
    }));
