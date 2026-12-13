import { MonitorIcon, SparklesIcon, WavesIcon, WindIcon } from 'lucide-react';
import type { MotionSetting } from '@attraccess/plugins-frontend-ui';

/** The icon the motion control shows for each motion setting (sidebar settings menu and mobile sheet). */
export const motionIcons: Record<MotionSetting, typeof MonitorIcon> = {
  system: MonitorIcon,
  full: SparklesIcon,
  calm: WavesIcon,
  off: WindIcon,
};
