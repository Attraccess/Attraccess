/** What the user picked: `system` follows the OS reduce-motion switch, the others override it. */
export type MotionSetting = 'system' | 'full' | 'calm' | 'off';
/** What the app actually does. */
export type MotionLevel = 'full' | 'calm' | 'off';

export const MOTION_STORAGE_KEY = 'attraccess-motion';
export const MOTION_SETTINGS: readonly MotionSetting[] = ['system', 'full', 'calm', 'off'];

export function parseMotionSetting(value: string | null | undefined): MotionSetting {
  return value === 'full' || value === 'calm' || value === 'off' || value === 'system' ? value : 'system';
}

/** An explicit choice wins over the OS switch; `system` maps reduce-motion to Off and everything else to Full. */
export function resolveMotionLevel(setting: MotionSetting, prefersReducedMotion: boolean): MotionLevel {
  if (setting === 'system') return prefersReducedMotion ? 'off' : 'full';
  return setting;
}

/** The next value of the cycling control: System → Full → Calm → Off → System. */
export function nextMotionSetting(setting: MotionSetting): MotionSetting {
  return MOTION_SETTINGS[(MOTION_SETTINGS.indexOf(setting) + 1) % MOTION_SETTINGS.length];
}
