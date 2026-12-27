import type { DeviceAction, DeviceDescription, DeviceStateEffect } from '@attraccess/plugins-backend-sdk';
import type { DesiredStateEntry } from './desired-state-store.port';
import { effectsOf, effectsUnfit, isSame, outlook, restoreSteps } from './state-effects';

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

describe('an action that cannot be done any more', () => {
  const level = { key: 'level', name, type: 'number' as const };
  const dim = [{ key: 'level', name, type: 'number' as const, required: true }];

  it('ends the states it set, and all that is not off when nobody knows which', () => {
    const [oneOn, twoOn] = ['one', 'two'].map((state) => act(`${state}-on`, [{ state, value: true }]));
    const off = act('three-off', [{ state: 'three', value: false }]);
    const older = [done('one-on', { one: true }), done('two-on', { two: true }), done('three-off', { three: false })];
    const device = described(oneOn, twoOn, off);
    expect(told(device, [...older, done('lost', { one: false })]).map(([key]) => key)).toEqual(['two-on', 'three-off']);
    expect(told(device, [...older, done('lost', {}, { effects: null })])).toEqual([['three-off', {}]]);
    // It is there after all, but switches nothing off, which is all that counts of it.
    const beep = done('one-on', {}, { effects: null, onlyOff: true });
    expect(told(device, [...older, beep])).toHaveLength(3);
  });

  it('would have set what it always sets; a number is no switching off, anything else may be', () => {
    expect(effectsUnfit(act('off', [{ state: 'on', value: false }], { arguments: dim }), [])).toEqual([
      { state: 'on', value: false },
    ]);
    const bright = act('dim', [{ state: 'level', argument: 'level' }], { arguments: dim });
    expect(effectsUnfit(bright, [level])).toEqual([]);
    expect(effectsUnfit(bright, [])).toBeNull();
    expect(effectsUnfit(act('set', [{ state: 'on', argument: 'value' }], { arguments: value }), [])).toBeNull();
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
