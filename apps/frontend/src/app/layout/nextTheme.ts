export type ThemeSetting = 'light' | 'dark' | 'system';

/** The theme the design control switches to: light, then dark, then system. */
export function nextTheme(theme: ThemeSetting): ThemeSetting {
  return theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
}
