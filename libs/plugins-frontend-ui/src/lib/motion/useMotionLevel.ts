import { useCallback, useSyncExternalStore } from 'react';
import { MotionLevel, MotionSetting, resolveMotionLevel } from './motionSetting';
import {
  getMotionSetting,
  getPrefersReducedMotion,
  setMotionSetting,
  subscribeMotionSetting,
  subscribePrefersReducedMotion,
} from './motionStore';

/**
 * The motion preference of this device: the stored `setting` (System, Full, Calm, Off) and the `level` it resolves to
 * right now. Styles read the level from `<html data-motion>` (see MotionLevelSync); components use it for what CSS
 * cannot decide, such as how often a clock updates.
 */
export function useMotionLevel(): {
  setting: MotionSetting;
  level: MotionLevel;
  setSetting: (next: MotionSetting) => void;
} {
  const setting = useSyncExternalStore(subscribeMotionSetting, getMotionSetting, () => 'system' as const);
  const reduced = useSyncExternalStore(subscribePrefersReducedMotion, getPrefersReducedMotion, () => false);
  const setSetting = useCallback((next: MotionSetting) => setMotionSetting(next), []);
  return { setting, level: resolveMotionLevel(setting, reduced), setSetting };
}
