import type { DeviceType } from '@attraccess/react-query-client';
import {
  ActivityIcon,
  BlindsIcon,
  BoxIcon,
  CpuIcon,
  FanIcon,
  GaugeIcon,
  LightbulbIcon,
  LockIcon,
  MonitorIcon,
  PlugIcon,
  PointerIcon,
  RouterIcon,
  DropletIcon,
  type LucideIcon,
} from 'lucide-react';
import { useSharedTranslations } from './useSharedTranslations';

const ICONS: Record<`${DeviceType}`, LucideIcon> = {
  plug: PlugIcon,
  light: LightbulbIcon,
  lock: LockIcon,
  cover: BlindsIcon,
  valve: DropletIcon,
  fan: FanIcon,
  sensor: ActivityIcon,
  meter: GaugeIcon,
  button: PointerIcon,
  computer: MonitorIcon,
  controller: CpuIcon,
  bridge: RouterIcon,
  other: BoxIcon,
};

/** What kind of device it is, as an icon that also has a name. */
export function DeviceTypeIcon({
  type,
  className = 'size-4',
}: Readonly<{ type: `${DeviceType}`; className?: string }>) {
  const { t } = useSharedTranslations();
  const Icon = ICONS[type];
  return <Icon role="img" aria-label={t(`types.${type}`)} className={`shrink-0 ${className}`} />;
}
