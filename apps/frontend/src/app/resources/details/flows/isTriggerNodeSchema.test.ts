import { describe, expect, it } from 'vitest';
import { isTriggerNodeSchema } from './isTriggerNodeSchema';

describe('isTriggerNodeSchema', () => {
  it('counts a core trigger, which reports no isInput, by its ports', () => {
    expect(isTriggerNodeSchema({ isInput: false, inputs: [], outputs: ['output'] })).toBe(true);
  });

  it('counts a plugin trigger by isInput', () => {
    expect(isTriggerNodeSchema({ isInput: true, inputs: [], outputs: ['output'] })).toBe(true);
  });

  it('does not count processing, output or terminal nodes', () => {
    expect(isTriggerNodeSchema({ isInput: false, inputs: ['input'], outputs: ['output'] })).toBe(false);
    expect(isTriggerNodeSchema({ isInput: false, inputs: ['input'], outputs: [] })).toBe(false);
    expect(isTriggerNodeSchema(undefined)).toBe(false);
  });
});
