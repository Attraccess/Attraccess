import { describe, expect, it } from 'vitest';
import { defaultActionKey, switchArgumentOf, withDefaultSwitch } from './defaultActions';

describe('defaultActionKey', () => {
  it.each([
    ['start', ['off', 'on', 'toggle'], 'on'],
    ['end', ['off', 'on', 'toggle'], 'off'],
    ['start', ['set'], 'set'],
    ['end', ['set', 'pulse'], 'set'],
    ['start', ['pulse'], null],
    ['end', [], null],
  ] as const)('picks for %s from %j', (phase, keys, expected) => {
    expect(defaultActionKey(phase, keys)).toBe(expected);
  });
});

describe('the switch of a "set" action', () => {
  const value = { arg_value: { type: 'boolean' } };

  it('finds a lone boolean argument', () => {
    expect(switchArgumentOf(value)).toBe('value');
    expect(switchArgumentOf({ ...value, arg_other: { type: 'string' } })).toBeNull();
    expect(switchArgumentOf({ arg_level: { type: 'number' } })).toBeNull();
  });

  it('is on at the start and off at the end, and leaves a chosen value alone', () => {
    expect(withDefaultSwitch('start', { action: 'set', args: {} }, value).args).toEqual({ value: true });
    expect(withDefaultSwitch('end', { action: 'set', args: {} }, value).args).toEqual({ value: false });
    expect(withDefaultSwitch('end', { action: 'set', args: { value: true } }, value).args).toEqual({ value: true });
    expect(withDefaultSwitch('start', { action: 'on', args: {} }, value).args).toEqual({});
  });
});
