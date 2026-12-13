// The components of a Gen2 (or later) `Shelly.GetStatus`: `<kind>:<id>`, each with its own fields.
import type { ActionKey, ComponentReading, ComponentValues, EventKey, StateKey } from './component';
import {
  field,
  fromWattHours,
  isRecord,
  known,
  measured,
  missing,
  onOff,
  percent,
  record,
  type Converter,
  type Fields,
} from './convert';

const numberOf = (key: string, kind: string): number[] => {
  const [prefix, id, rest] = key.split(':');
  return prefix === kind && rest === undefined && /^\d+$/.test(id ?? '') ? [Number(id)] : [];
};

const idsOf = (status: Fields, kind: string): number[] =>
  Object.keys(status)
    .filter((key) => isRecord(status[key]))
    .flatMap((key) => numberOf(key, kind))
    .sort((a, b) => a - b);

/** A field of a nested object; a null object means the device has no value now. */
const nested = (key: StateKey, from: Fields, name: string, inner: string, convert: Converter): ComponentValues =>
  from[name] === null ? { [key]: missing('null_from_device') } : field(key, record(from[name]), inner, convert);

const measurements = (part: Fields): ComponentValues => ({
  ...field('power', part, 'apower', measured),
  ...nested('energy', part, 'aenergy', 'total', fromWattHours),
  ...field('voltage', part, 'voltage', measured),
  ...field('current', part, 'current', measured),
  ...nested('temperature', part, 'temperature', 'tC', measured),
});

type Reader = (part: Fields, status: Fields, id: number) => Omit<ComponentReading, 'kind' | 'id'>;
const only = (values: ComponentValues) => ({ values, actions: [], events: [] });

const SWITCH_ACTIONS: ActionKey[] = ['on', 'off', 'toggle'];
const output: Reader = (part) => ({
  values: { ...field('on', part, 'output', onOff), ...measurements(part) },
  actions: SWITCH_ACTIONS,
  events: [],
});

const light: Reader = (part) => ({
  values: {
    ...field('on', part, 'output', onOff),
    ...field('brightness', part, 'brightness', percent),
    ...measurements(part),
  },
  actions: Object.hasOwn(part, 'brightness') ? [...SWITCH_ACTIONS, 'brightness'] : SWITCH_ACTIONS,
  events: [],
});

const COVER_STATES = ['open', 'closed', 'opening', 'closing', 'stopped', 'calibrating'];
const coverState: Converter = (raw) =>
  typeof raw === 'string' && COVER_STATES.includes(raw) ? known(raw) : missing('malformed');

const cover: Reader = (part) => {
  // Only a calibrated cover knows where it is and can be sent to a position.
  const positioned = part.pos_control === true;
  return {
    values: {
      ...field('state', part, 'state', coverState),
      ...(positioned ? field('position', part, 'current_pos', percent) : {}),
      ...measurements(part),
    },
    actions: positioned ? ['open', 'close', 'stop', 'position'] : ['open', 'close', 'stop'],
    events: [],
  };
};

const PUSHES: EventKey[] = ['short', 'double', 'triple', 'long'];
/** A button has no state, which the device says with null, and reports pushes. A switch input is on or off. */
const input: Reader = (part) =>
  part.state === null
    ? { values: {}, actions: [], events: PUSHES }
    : only(typeof part.state === 'boolean' ? field('on', part, 'state', onOff) : {});

const energyMeter: Reader = (part, status, id) =>
  only({
    ...field('power', part, 'act_power', measured),
    // The counter is a component of its own.
    ...field('energy', record(status[`em1data:${id}`]), 'total_act_energy', fromWattHours),
    ...field('voltage', part, 'voltage', measured),
    ...field('current', part, 'current', measured),
  });

const threePhaseTotal: Reader = (part, status, id) =>
  only({
    ...field('power', part, 'total_act_power', measured),
    ...field('energy', record(status[`emdata:${id}`]), 'total_act', fromWattHours),
    ...field('current', part, 'total_current', measured),
  });

const phase =
  (letter: string): Reader =>
  (part, status, id) =>
    only({
      ...field('power', part, `${letter}_act_power`, measured),
      ...field('energy', record(status[`emdata:${id}`]), `${letter}_total_act_energy`, fromWattHours),
      ...field('voltage', part, `${letter}_voltage`, measured),
      ...field('current', part, `${letter}_current`, measured),
    });

/** The kind of the part, the component it comes from, and how that is read. */
const KINDS: readonly (readonly [kind: string, source: string, read: Reader])[] = [
  ['switch', 'switch', output],
  ['light', 'light', light],
  ['rgb', 'rgb', light],
  ['rgbw', 'rgbw', light],
  ['cct', 'cct', light],
  ['rgbcct', 'rgbcct', light],
  ['cover', 'cover', cover],
  ['input', 'input', input],
  ['pm1', 'pm1', (part) => only(measurements(part))],
  ['em1', 'em1', energyMeter],
  ['em', 'em', threePhaseTotal],
  ['em-a', 'em', phase('a')],
  ['em-b', 'em', phase('b')],
  ['em-c', 'em', phase('c')],
  ['temperature', 'temperature', (part) => only(field('temperature', part, 'tC', measured))],
];

export const readGen2 = (status: Fields): ComponentReading[] =>
  KINDS.flatMap(([kind, source, read]) =>
    idsOf(status, source).map((id) => ({ kind, id, ...read(record(status[`${source}:${id}`]), status, id) })),
  );
