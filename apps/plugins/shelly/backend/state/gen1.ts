// The components of a Gen1 `/status`: lists in which a place is the component's number. They get the part names the
// later generations use, so a relay is a `switch` here too.
import type { ActionKey, ComponentReading, ComponentValues, EventKey } from './component';
import {
  field,
  fromWattHours,
  fromWattMinutes,
  isRecord,
  known,
  list,
  measured,
  missing,
  onOff,
  percent,
  record,
  type Converter,
  type Fields,
  type ReadValue,
} from './convert';

type Details = Omit<ComponentReading, 'kind' | 'id'>;

const components = (kind: string, entries: unknown, read: (entry: Fields, id: number) => Details): ComponentReading[] =>
  list(entries).flatMap((entry, id) => (isRecord(entry) ? [{ kind, id, ...read(entry, id) }] : []));

/** Gen1 meters say themselves when their reading is not valid. */
const valid = (meter: Fields, values: ComponentValues): ComponentValues =>
  meter.is_valid === false
    ? Object.fromEntries(Object.keys(values).map((key) => [key, missing('invalid_reading')]))
    : values;

const meterValues = (meter: Fields, energy: Converter): ComponentValues =>
  valid(meter, {
    ...field('power', meter, 'power', measured),
    ...field('energy', meter, 'total', energy),
    ...field('voltage', meter, 'voltage', measured),
    ...field('current', meter, 'current', measured),
  });

/** The outputs the `meters` belong to: one kind of output with a meter each. A shared meter belongs to none. */
function meteredOutputs(status: Fields): { field: 'relays' | 'lights'; count: number } | null {
  const [relays, lights] = [list(status.relays).length, list(status.lights).length];
  if (relays > 0 && lights > 0) return null;
  const owner =
    relays > 0 ? ({ field: 'relays', count: relays } as const) : ({ field: 'lights', count: lights } as const);
  return owner.count > 0 && list(status.meters).length >= owner.count ? owner : null;
}

const SWITCH_ACTIONS: ActionKey[] = ['on', 'off', 'toggle'];

function outputs(status: Fields, kind: 'switch' | 'light', from: 'relays' | 'lights'): ComponentReading[] {
  const metered = meteredOutputs(status)?.field === from;
  return components(kind, status[from], (entry, id) => {
    // In color mode the light has no brightness, only a gain.
    const dimmable = kind === 'light' && entry.mode !== 'color' && typeof entry.brightness === 'number';
    return {
      values: {
        ...field('on', entry, 'ison', onOff),
        ...(dimmable ? field('brightness', entry, 'brightness', percent) : {}),
        ...(metered ? meterValues(record(list(status.meters)[id]), fromWattMinutes) : {}),
      },
      actions: dimmable ? [...SWITCH_ACTIONS, 'brightness'] : SWITCH_ACTIONS,
      events: [],
    };
  });
}

const MOVING: Record<string, string> = { open: 'opening', close: 'closing' };

/** Gen1 says which way the motor runs. Where it stopped tells a calibrated roller by its position. */
function rollerState(roller: Fields, positioned: boolean): ReadValue {
  if (roller.calibrating === true) return known('calibrating');
  const moving = MOVING[String(roller.state)];
  if (moving) return known(moving);
  if (roller.state !== 'stop') return missing('malformed');
  if (positioned && roller.current_pos === 100) return known('open');
  return known(positioned && roller.current_pos === 0 ? 'closed' : 'stopped');
}

function roller(entry: Fields): Details {
  const positioned = entry.positioning === true;
  return {
    values: {
      ...(Object.hasOwn(entry, 'state') ? { state: rollerState(entry, positioned) } : {}),
      ...(positioned ? field('position', entry, 'current_pos', percent) : {}),
      ...valid(entry, field('power', entry, 'power', measured)),
    },
    actions: positioned ? ['open', 'close', 'stop', 'position'] : ['open', 'close', 'stop'],
    events: [],
  };
}

/** Only these count presses; the inputs of every other Gen1 device know short and long ones. */
const COUNTS_PRESSES = /^(SHIX3|SHBTN)-/;

const inputState: Converter = (raw) => (raw === 0 || raw === 1 ? known(raw === 1) : missing('malformed'));

function input(entry: Fields, model: string | null): Details {
  const events: EventKey[] = COUNTS_PRESSES.test(model ?? '')
    ? ['short', 'double', 'triple', 'long']
    : ['short', 'long'];
  return {
    values: field('on', entry, 'input', inputState),
    actions: [],
    events: typeof entry.event_cnt === 'number' ? events : [],
  };
}

/** What belongs to the device as a whole. */
function wholeDevice(status: Fields): ComponentReading[] {
  const tmp = record(status.tmp);
  const values: ComponentValues = {
    ...valid(tmp, field('temperature', tmp, 'tC', measured)),
    ...field('voltage', status, 'voltage', measured),
  };
  return [{ kind: 'device', id: 0, values, actions: [], events: [] }];
}

export const readGen1 = (status: Fields, model: string | null): ComponentReading[] => [
  ...outputs(status, 'switch', 'relays'),
  ...components('cover', status.rollers, roller),
  ...outputs(status, 'light', 'lights'),
  ...components('input', status.inputs, (entry) => input(entry, model)),
  ...components('meter', status.meters, (entry) => ({
    values: meterValues(entry, fromWattMinutes),
    actions: [],
    events: [],
  })).filter(({ id }) => id >= (meteredOutputs(status)?.count ?? 0)),
  ...components('emeter', status.emeters, (entry) => ({
    values: meterValues(entry, fromWattHours),
    actions: [],
    events: [],
  })),
  ...wholeDevice(status),
];
