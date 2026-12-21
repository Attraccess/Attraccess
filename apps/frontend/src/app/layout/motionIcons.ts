import { MonitorCogIcon, SparklesIcon, WavesIcon, WindIcon } from 'lucide-react';
import type { MotionSetting } from '@attraccess/plugins-frontend-ui';

/**
 * The icon the motion control shows for each motion setting (sidebar settings menu and mobile sheet). None of them is
 * one of `themeIcons`: the two controls sit side by side, and "System" for both must not look the same.
 */
export const motionIcons: Record<MotionSetting, typeof MonitorCogIcon> = {
  system: MonitorCogIcon,
  full: SparklesIcon,
  calm: WavesIcon,
  off: WindIcon,
};
