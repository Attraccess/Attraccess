// The node types a prompt lists, with their settings and what each device node puts into the flow's data.
import { HEALTH_CHOICES } from '../../../devices/model/node-config';
import { deviceNodeKindOf, type DeviceNodeKind } from '../../../devices/flow/device-node-kind';
import type { ResourceFlowNodeSchemaDto } from '../dto/resource-flow-node-schemas-response.dto';
import { replacementOf } from './old-node-types';

const DEVICE = {
  provider: 'provider of the device',
  deviceId: 'deviceId of the device',
  label: 'name of the result in the flow data: letters, digits, "_" and "-", unique in the flow',
};
const PART = { part: 'key of a part' };
const FAILURE = {
  failureBehavior:
    '"fail-flow" (default) ends the run, "failure-output" continues on the output "failure", "log-and-continue" continues on "output"',
};
const DEVICE_RESULT = 'provider, deviceId, deviceName, part';
const STATE_RESULT = `${DEVICE_RESULT}, state, available, value, unit, observedAt, freshness, stale, quality, reason, lastKnown`;
const EVENT_RESULT = `${DEVICE_RESULT}, event, eventId, data, observedAt, observation`;

const DEVICE_NODES: Readonly<Record<DeviceNodeKind, { settings: Record<string, string>; result: string }>> = {
  changed: {
    settings: {
      ...DEVICE,
      ...PART,
      state: 'key of a state',
      startWhen: '"any" (default), "becomes" (with equals), for numbers also "above" and "below" (with limit)',
      equals: 'text: the value of "becomes"; "true" or "false" for a boolean state',
      limit: 'number',
      hysteresis: 'number, default 0',
      minimumChange: 'number, default 0; only for numbers with "any"',
      minimumInterval: 'whole seconds between two starts, default 0',
      checkCurrent: 'boolean, default false: also check the value found after an interruption',
    },
    result: `${STATE_RESULT}, previousValue, observation`,
  },
  event: {
    settings: {
      ...DEVICE,
      ...PART,
      event: 'key of an event',
      'filter_<key>': 'optional: only events with this value of the filter',
      includeMissed: 'boolean, default false',
    },
    result: EVENT_RESULT,
  },
  health: {
    settings: {
      ...DEVICE,
      startWhen: '"any" (default) or "becomes" (with states)',
      states: `list of ${HEALTH_CHOICES.map((state) => `"${state}"`).join(', ')}`,
      checkCurrent:
        'boolean, default false; only with "becomes": also start for the first health found after a start of Attraccess or its plugin, or after an interruption',
      ignoreConnectionLoss:
        'boolean, default false; only for the providers "http" and "mqtt": a lost connection to the MQTT server is no change of the health',
    },
    result: `${DEVICE_RESULT}, health, previousHealth (null for the first health found), reason, since`,
  },
  read: {
    settings: {
      ...DEVICE,
      ...PART,
      state: 'key of a state',
      readFrom: '"device" (default) asks the device now, "last" takes the last known value',
      ...FAILURE,
    },
    result: STATE_RESULT,
  },
  wait: {
    settings: {
      ...DEVICE,
      ...PART,
      waitFor: '"state" (default) or "event"',
      state: 'key of a state, for "state"',
      condition: '"equals", for numbers also "above" and "below"',
      equals: 'text: the value of a state that is no number',
      limit: 'number: the value of a number state, for all three conditions',
      event: 'key of an event, for "event"',
      'filter_<key>': 'optional: only events with this value of the filter',
      timeout: 'seconds, default 30',
      onTimeout: '"output" (default) continues on the output "timeout", "failure" counts as a failure',
      ...FAILURE,
    },
    result: `outcome, and for a state ${STATE_RESULT}, for an event ${EVENT_RESULT}`,
  },
  control: {
    settings: {
      ...DEVICE,
      parts: 'list of part keys',
      action: 'key of an action',
      'arg_<key>': 'value of an argument; a template is allowed',
      ...FAILURE,
    },
    result: `${DEVICE_RESULT}, action, outcome, reason, data (the answer of the device: a response body, or topic and payload of an MQTT reply)`,
  },
};

/** The schema without what only the editor needs. */
function withoutTranslations(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutTranslations);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'translations' && key !== '$schema')
      .map(([key, child]) => [key, withoutTranslations(child)]),
  );
}

const nodeEntry = ({ type, description, inputs, outputs, configSchema }: ResourceFlowNodeSchemaDto) => {
  const kind = deviceNodeKindOf(type);
  const settings = kind
    ? { settings: DEVICE_NODES[kind].settings, resultUnderLabel: DEVICE_NODES[kind].result }
    : { settings: withoutTranslations(configSchema) };
  return { type: type as string, ...(description ? { description } : {}), inputs, outputs, ...settings };
};

/** The nodes this flow can use. */
export const nodeCatalogue = (schemas: readonly ResourceFlowNodeSchemaDto[], scope: 'resource' | 'global') =>
  schemas
    .filter(
      ({ type, supportedByResource, supportedFlowScopes }) =>
        !replacementOf(type) && supportedByResource && supportedFlowScopes.includes(scope),
    )
    .map(nodeEntry);
export type NodeEntry = ReturnType<typeof nodeCatalogue>[number];
