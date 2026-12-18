// The tabs of the plugin's section under Settings: one entry each, in display order. A tab's content is one
// self-contained component (../tabs/*).
import {
  ActivityIcon,
  BatteryMediumIcon,
  DownloadCloudIcon,
  NetworkIcon,
  ServerCogIcon,
  WaypointsIcon,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import type { MatterSettingsTabKey } from '../matterPaths';
import type { MatterPermissions } from '../permissions';
import { BatteriesTab } from '../tabs/BatteriesTab';
import { HealthTab } from '../tabs/HealthTab';
import { InfrastructureTab } from '../tabs/InfrastructureTab';
import { NetworkTab } from '../tabs/NetworkTab';
import { ThreadTab } from '../tabs/ThreadTab';
import { UpdatesTab } from '../tabs/UpdatesTab';

export interface MatterSettingsTab {
  key: MatterSettingsTabKey;
  icon: ReactNode;
  /** Who sees the tab. Actions inside it check their own permission. */
  isVisible: (permissions: MatterPermissions) => boolean;
  Content: ComponentType;
}

const icon = (Icon: typeof NetworkIcon) => <Icon className="mt:h-4 mt:w-4" />;

export const MATTER_SETTINGS_TABS: readonly MatterSettingsTab[] = [
  { key: 'network', icon: icon(WaypointsIcon), isVisible: (p) => p.canRead, Content: NetworkTab },
  { key: 'thread', icon: icon(NetworkIcon), isVisible: (p) => p.canReadThread, Content: ThreadTab },
  { key: 'infrastructure', icon: icon(ServerCogIcon), isVisible: (p) => p.canRead, Content: InfrastructureTab },
  { key: 'batteries', icon: icon(BatteryMediumIcon), isVisible: (p) => p.canRead, Content: BatteriesTab },
  { key: 'health', icon: icon(ActivityIcon), isVisible: (p) => p.canRead || p.canReadThread, Content: HealthTab },
  { key: 'updates', icon: icon(DownloadCloudIcon), isVisible: (p) => p.canRead, Content: UpdatesTab },
];
