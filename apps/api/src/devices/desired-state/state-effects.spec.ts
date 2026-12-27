import type { DeviceAction, DeviceDescription, DeviceStateEffect } from '@attraccess/plugins-backend-sdk';
import type { DesiredStateEntry } from './desired-state-store.port';
import { effectsOf, isSame, outlook, restoreSteps } from './state-effects';

const name = { en: 'x', de: 'x' };
const act = (key: string, sets: DeviceStateEffect[], more: Partial<DeviceAction> = {}): DeviceAction => ({
  key,
  name,
  timeoutSeconds: 1,
  confirms: true,
  sets,
  ...more,
});
const value = [{ key: 'value', name, type: 'boolean' as const, required: true }];
const described = (...actions: DeviceAction[]): DeviceDescription => ({
  id: 'relays',
  name: 'Relays',
  health: { state: 'reachable', reason: null, since: null },
  parts: [{ key: 'main', name, states: [], events: [], actions }],
});
let id = 0;
const done = (action: string, set: Record<string, boolean | string | number | null>, more = {}): DesiredStateEntry => ({
  provider: 'fake',
  deviceId: 'relays',
  id: ++id,
  part: 'main',
  action,
  arguments: {},
  effects: Object.entries(set).map(([state, one]) => ({ state, value: one })),
  onlyOff: false,
  refused: false,
  delivered: true,
  attemptId: null,
  resourceId: null,
  ...more,
});
const told = (device: DeviceDescription, entries: DesiredStateEntry[], mode: 'restore' | 'off' = 'restore') =>
  restoreSteps(outlook(entries, device), device, mode).map((step) => [step.action, step.arguments]);

describe('what is done again for a device that returned', () => {
  const allOff = act('all-off', [
    { state: 'one', value: false },
    { state: 'two', value: false },
  ]);
  const twoOn = act('two-on', [{ state: 'two', value: true }]);

  it('is another action when the first one would undo what was set later', () => {
    const entries = [done('all-off', { one: false, two: false }), done('two-on', { two: true })];
    const oneOff = act('one-off', [{ state: 'one', value: false }]);
    expect(told(described(allOff, twoOn, oneOff), entries)).toEqual([
      ['one-off', {}],
      ['two-on', {}],
    ]);
    const set = act('set', [{ state: 'one', argument: 'value' }], { arguments: value });
    expect(told(described(allOff, twoOn, set), entries, 'off')).toEqual([['set', { value: false }]]);
    // Nothing else does it: the later one still counts.
    expect(told(described(allOff, twoOn), entries)).toEqual([['two-on', {}]]);
  });

  it('never sets a state again that something newer ended', () => {
    const scene = act('scene', [
      { state: 'one', value: true },
      { state: 'two', value: true },
    ]);
    const twoOff = act('two-off', [{ state: 'two', value: false }]);
    const entries = [done('scene', { one: true, two: true }), done('two-off', { two: null })];
    expect(told(described(scene, twoOff), entries)).toEqual([]);
    const oneOn = act('one-on', [{ state: 'one', value: true }]);
    expect(told(described(scene, twoOff, oneOn), entries)).toEqual([['one-on', {}]]);
    // The same when only what was switched off still counts.
    const left = [done('scene', { one: true, two: true }), done('two-on', { two: null }, { onlyOff: true })];
    expect(told(described(scene, twoOn), left)).toEqual([]);
    expect(outlook(left, described(scene, twoOn)).gone).toEqual([]);
  });

  it('switches nothing on when only off counts, whatever else the action does', () => {
    const swap = act('swap', [
      { state: 'one', value: false },
      { state: 'two', value: true },
    ]);
    expect(told(described(swap), [done('swap', { one: false, two: true })], 'off')).toEqual([]);
    expect(told(described(swap), [done('swap', { one: false }, { onlyOff: true })])).toEqual([]);
    const oneOff = act('one-off', [{ state: 'one', value: false }]);
    expect(told(described(swap, oneOff), [done('swap', { one: false, two: true })], 'off')).toEqual([['one-off', {}]]);
  });

  it('leaves out what a later action ended, such as a colour after white', () => {
    const colour = act('colour', [{ state: 'colour', value: 'red' }]);
    const white = act('white', [
      { state: 'warmth', value: 300 },
      { state: 'colour', value: null },
    ]);
    const entries = [done('colour', { colour: 'red' }), done('white', { warmth: 300, colour: null })];
    expect(told(described(colour, white), entries)).toEqual([['white', {}]]);
  });

  it('is nothing for an action that cannot be called any more, which is told apart from a replaced one', () => {
    const set = act('set', [{ state: 'one', argument: 'value' }], { arguments: value });
    const wrong = done('set', { one: true }, { arguments: { value: 'maybe' } });
    expect(outlook([wrong], described(set))).toEqual({ remembered: [], ended: [], gone: [wrong], outrun: [] });
    const unknown = done('two-on', {}, { effects: null });
    const newer = done('two-on', { two: true });
    expect(outlook([unknown, newer], described(twoOn))).toMatchObject({ gone: [], outrun: [unknown] });
  });
});

describe('an action that the device does not have now', () => {
  const on = act('on', [{ state: 'on', value: true }]);

  it('holds back what is older and says otherwise, but not what says the same or is about something else', () => {
    const other = act('other', [{ state: 'two', value: true }]);
    const older = [done('on', { on: true }), done('other', { two: true })];
    expect(told(described(on, other), [...older, done('lost', { on: false })])).toEqual([['other', {}]]);
    expect(told(described(on, other), [...older, done('lost', { on: true })])).toHaveLength(2);
  });

  it('holds nothing back when nobody knows what it set: that is settled when the session ends', () => {
    const entries = [done('on', { on: true }), done('lost', {}, { effects: null })];
    expect(told(described(on), entries)).toEqual([['on', {}]]);
    expect(outlook(entries, described(on)).outrun).toEqual([]);
  });
});

describe('an action of which only switching off counts', () => {
  const set = act(
    'set',
    [
      { state: 'on', argument: 'on' },
      { state: 'level', argument: 'level' },
    ],
    {
      arguments: [
        { key: 'on', name, type: 'boolean' },
        { key: 'level', name, type: 'number' },
      ],
    },
  );

  it('ends the rest it would have set when it switches off, and counts for nothing when it does not', () => {
    const late = (values: Record<string, boolean | number>) =>
      outlook([done('set', {}, { effects: null, onlyOff: true, arguments: values })], described(set));
    expect(late({ on: false, level: 0 })).toMatchObject({
      remembered: [{ state: 'on', value: false }],
      ended: [{ state: 'level' }],
    });
    expect(late({ on: true, level: 5 })).toMatchObject({ remembered: [], ended: [], gone: [{ action: 'set' }] });
  });
});

describe('comparing with what the device says', () => {
  const level = { key: 'level', name, type: 'number' as const, min: 0, max: 200 };

  it.each([
    [100, 101.5, true],
    [100, 103, false],
    ['ON', 'on', true],
    [true, 'true', false],
    [false, null, false],
  ])('takes %j and %j as the same: %j', (wanted, found, same) => {
    expect(isSame(wanted, found, level)).toBe(same);
  });

  it('counts the text "OFF" as off', () => {
    const device = described(act('off', [{ state: 'power', value: 'OFF' }]));
    expect(told(device, [done('off', { power: 'OFF' })], 'off')).toEqual([['off', {}]]);
  });

  it('ignores what a plugin declares wrongly', () => {
    expect(effectsOf(act('x', [null, { state: 1 }, { state: 'a', value: {} }] as never), {})).toEqual([]);
  });
});
