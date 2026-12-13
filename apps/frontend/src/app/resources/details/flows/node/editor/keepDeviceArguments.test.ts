import { describe, expect, it } from 'vitest';
import { keepDeviceArguments } from './keepDeviceArguments';

const saved = { provider: 'matter', deviceId: 'lamp', action: 'dim', arg_level: 5, arg_time: 3, label: 'a' };

describe('keepDeviceArguments', () => {
  it('keeps the arguments a device no longer describes while the action stays the same', () => {
    const next = { provider: 'matter', deviceId: 'lamp', action: 'dim', arg_level: 7, label: 'b' };
    expect(keepDeviceArguments('output.device.control', saved, next)).toEqual({ ...next, arg_time: 3 });
  });

  it('leaves a value out that was cleared on purpose', () => {
    const next = { ...saved, arg_time: undefined };
    expect(keepDeviceArguments('output.device.control', saved, next)).toBe(next);
  });

  it('keeps nothing for another action or another type of node', () => {
    const next = { provider: 'matter', deviceId: 'lamp', action: 'on' };
    expect(keepDeviceArguments('output.device.control', saved, next)).toBe(next);
    expect(keepDeviceArguments('plugin.example.set', saved, { ...next, action: 'dim' })).toEqual({
      ...next,
      action: 'dim',
    });
  });
});
