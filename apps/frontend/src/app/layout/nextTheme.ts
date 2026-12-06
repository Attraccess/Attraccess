import type { Theme } from '@attraccess/ui';

/**
 * The theme the design control switches to: light, then dark, then system, then the hidden Windows 98 design once the
 * Konami code has unlocked it.
 */
export function nextTheme(theme: Theme, win98Unlocked: boolean): Theme {
  if (theme === 'light') return 'dark';
  if (theme === 'dark') return 'system';
  if (theme === 'system' && win98Unlocked) return 'win98';
  return 'light';
}
