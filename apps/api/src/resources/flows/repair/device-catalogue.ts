// What a prompt says about the devices: the IDs a flow needs and the names that explain them. No addresses and no
// default values of arguments, which can be logins; a name somebody wrote a login into is masked.
import type {
  DeviceAction,
  DeviceArgument,
  DeviceDescription,
  DeviceEvent,
  DeviceOption,
  DevicePart,
  DeviceState,
} from '@attraccess/plugins-backend-sdk';
import { redactFlowData } from '../flow-audit';

const valuesOf = (options: readonly DeviceOption[] | undefined) =>
  options?.length ? { values: options.map(({ value }) => value) } : {};
const unitOf = (unit: string | null | undefined) => (unit ? { unit } : {});

const stateEntry = ({ key, name, type, unit, options }: DeviceState) => ({
  key,
  name: name.en,
  type,
  ...unitOf(unit),
  ...valuesOf(options),
});

const eventEntry = ({ key, name, filters = [] }: DeviceEvent) => ({
  key,
  name: name.en,
  ...(filters.length > 0
    ? { filters: filters.map((filter) => ({ key: filter.key, type: filter.type, ...valuesOf(filter.options) })) }
    : {}),
});

const argumentEntry = (argument: DeviceArgument) => ({
  key: argument.key,
  name: argument.name.en,
  type: argument.type,
  required: argument.required === true,
  ...('unit' in argument ? unitOf(argument.unit) : {}),
  ...('min' in argument ? { min: argument.min } : {}),
  ...('max' in argument ? { max: argument.max } : {}),
  ...('options' in argument ? valuesOf(argument.options) : {}),
});

const actionEntry = ({ key, name, arguments: args = [] }: DeviceAction) => ({
  key,
  name: name.en,
  ...(args.length > 0 ? { arguments: args.map(argumentEntry) } : {}),
});

const partEntry = ({ key, name, states, events, actions }: DevicePart) => ({
  key,
  name: name.en,
  ...(states.length > 0 ? { states: states.map(stateEntry) } : {}),
  ...(events.length > 0 ? { events: events.map(eventEntry) } : {}),
  ...(actions.length > 0 ? { actions: actions.map(actionEntry) } : {}),
});

const entryOf = (provider: string, { id, name, type, parts }: DeviceDescription) => ({
  provider,
  deviceId: id,
  name,
  type,
  parts: parts.map(partEntry),
});
export type DeviceEntry = ReturnType<typeof entryOf>;

export const deviceEntry = (provider: string, device: DeviceDescription): DeviceEntry =>
  redactFlowData(entryOf(provider, device)) as DeviceEntry;
