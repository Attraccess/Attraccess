import { AppWindowIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react';
import type { Theme } from '@attraccess/ui';

/** The icon the design control shows for each theme setting (sidebar settings menu and mobile sheet). */
export const themeIcons: Record<Theme, typeof SunIcon> = {
  light: SunIcon,
  dark: MoonIcon,
  system: MonitorIcon,
  win98: AppWindowIcon,
};
