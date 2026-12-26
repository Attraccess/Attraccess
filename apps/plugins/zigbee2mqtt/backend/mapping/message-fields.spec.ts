// What the description says about the messages has to be what is really sent and read: Attraccess compares it with a
// hand-made MQTT device before it replaces that one.
import type { DeviceArgument, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { EXPOSES } from '../testing/devices.fixture';
import { mapExposes } from './map-exposes';

const example = (argument: DeviceArgument): DeviceValue => {
  if (argument.type === 'color') return '#ff8800';
  if (argument.type === 'choice') return argument.options[0].value;
  return argument.type === 'number' ? (argument.max ?? 50) : 'text';
};

const flat = (value: unknown, path: string): [string, unknown][] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, inner]) => flat(inner, path ? `${path}.${key}` : key))
    : [[path, value]];

describe.each(Object.keys(EXPOSES) as (keyof typeof EXPOSES)[])('the messages of %s', (kind) => {
  const model = mapExposes(EXPOSES[kind]);

  it('hold exactly the fields the actions name', () => {
    for (const { action, sets, command } of model.actions) {
      if (!sets) continue;
      const args = Object.fromEntries((action.arguments ?? []).map((entry) => [entry.key, example(entry)]));
      const sent = command(args);
      const told = sets
        .filter(({ implied }) => !implied)
        .map(({ property, value, argument, factor }) => {
          if (argument === undefined) return [property, value];
          const given = args[argument];
          return [property, typeof given === 'number' && factor ? Math.round(given * factor) : given];
        });
      const payload = typeof sent === 'string' ? sent : flat(sent.payload, '');
      const isComputed = sets.some(({ factor }) => factor === null);
      const fields = (entries: unknown) => (entries as [string, unknown][]).map(([name]) => name);
      expect([action.key, isComputed ? fields(payload) : payload]).toEqual([
        action.key,
        isComputed ? fields(told) : told,
      ]);
    }
  });

  it('are read as the values say', () => {
    for (const { state, decode, reads, property } of model.states) {
      if (state.type === 'boolean') {
        // The texts of the values, as they stand in the JSON.
        const raw = (text?: string) => (text === 'true' ? true : text === 'false' ? false : text);
        expect([property, decode(raw(reads?.onValue)), decode(raw(reads?.offValue))]).toEqual([property, true, false]);
      }
      if (state.type === 'number' && reads?.factor !== null)
        expect(decode(200)).toBeCloseTo(200 * (reads?.factor ?? 1), -0.5);
    }
  });
});

it('says it in the description', () => {
  const [main] = mapExposes(EXPOSES.colorLight).parts;
  expect(main.states.find(({ key }) => key === 'brightness')?.mqtt).toEqual({
    property: 'brightness',
    factor: 100 / 254,
  });
  expect(main.actions.find(({ key }) => key === 'on')?.mqtt).toEqual([{ property: 'state', value: 'ON' }]);
  expect(main.actions.find(({ key }) => key === 'color')?.mqtt).toEqual([{ property: 'color.hex', argument: 'color' }]);
});
