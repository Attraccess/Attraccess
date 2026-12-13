import { describe, expect, it } from 'vitest';
import { nextMotionSetting, parseMotionSetting, resolveMotionLevel } from './motionSetting';

describe('motion setting', () => {
  it('follows the OS reduce-motion switch only for System', () => {
    expect(resolveMotionLevel('system', true)).toBe('off');
    expect(resolveMotionLevel('system', false)).toBe('full');
  });

  it('lets an explicit choice win over the OS switch', () => {
    expect(resolveMotionLevel('full', true)).toBe('full');
    expect(resolveMotionLevel('calm', true)).toBe('calm');
    expect(resolveMotionLevel('off', false)).toBe('off');
  });

  it('falls back to System for unknown stored values', () => {
    expect(parseMotionSetting(null)).toBe('system');
    expect(parseMotionSetting('wobbly')).toBe('system');
    expect(parseMotionSetting('calm')).toBe('calm');
  });

  it('cycles System → Full → Calm → Off → System', () => {
    expect(nextMotionSetting('system')).toBe('full');
    expect(nextMotionSetting('full')).toBe('calm');
    expect(nextMotionSetting('calm')).toBe('off');
    expect(nextMotionSetting('off')).toBe('system');
  });
});
