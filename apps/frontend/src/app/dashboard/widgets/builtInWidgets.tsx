import { ComponentType } from 'react';
import type { DashboardWidgetRenderProps } from '@attraccess/plugins-frontend-sdk';
import type { SystemPermission } from '@attraccess/shared';
import {
  ActivityIcon,
  ChartColumnIcon,
  ChartNoAxesCombinedIcon,
  CreditCardIcon,
  DatabaseIcon,
  HistoryIcon,
  LucideProps,
  MessageSquareIcon,
  ScanLineIcon,
  TimerIcon,
  UsersIcon,
} from 'lucide-react';
import { TileSize } from '../sizes';
import { BalanceWidget } from './BalanceWidget';
import { BuiltInGalleryGroupId } from './groups';
import { BuiltInWidgetId } from './ids';
import { MessagesUnreadChip, MessagesWidget } from './MessagesWidget';
import { MySessionsWidget } from './MySessionsWidget';
import { MyUsageWidget } from './MyUsageWidget';
import { ReadersWidget } from './ReadersWidget';
import { RecentlyUsedWidget } from './RecentlyUsedWidget';
import { ResourcesInUseWidget } from './ResourcesInUseWidget';
import { ResourcesWidget } from './ResourcesWidget';
import { TotalUsageWidget } from './TotalUsageWidget';
import { UnverifiedUsersChip, UsersWidget } from './UsersWidget';
import type { HeaderExtraProps } from './widgetsContext';

export interface BuiltInWidget {
  id: BuiltInWidgetId;
  icon: ComponentType<LucideProps>;
  /** The page the widget stands for and its header links to. It is offered to users who may open it, license included. */
  page: string;
  /** Needed on top of the page: the widget shows what only some viewers of the page may see. */
  permission?: SystemPermission;
  /** The query the header link opens the page with. */
  search?: (viewer: { id: number; canSeeOthers: boolean }) => string;
  group: BuiltInGalleryGroupId;
  sizes: TileSize[];
  defaultSize: TileSize;
  hasFields?: boolean;
  Body: ComponentType<DashboardWidgetRenderProps>;
  HeaderExtra?: ComponentType<HeaderExtraProps>;
}

const ALL_SIZES: TileSize[] = ['small', 'medium', 'large'];

/**
 * The built-in widgets, in their gallery order within each group. Titles, descriptions and search keywords:
 * widgets/en.json `<id>.title`, `<id>.description` and `<id>.keywords`.
 */
export const BUILT_IN_WIDGETS: readonly BuiltInWidget[] = [
  {
    id: 'messages',
    icon: MessageSquareIcon,
    page: '/messages',
    group: 'messages',
    sizes: ALL_SIZES,
    defaultSize: 'medium',
    Body: MessagesWidget,
    HeaderExtra: MessagesUnreadChip,
  },
  {
    id: 'my-sessions',
    icon: TimerIcon,
    page: '/resources',
    group: 'resources',
    sizes: ALL_SIZES,
    defaultSize: 'medium',
    Body: MySessionsWidget,
  },
  {
    id: 'recently-used',
    icon: HistoryIcon,
    page: '/resources',
    group: 'resources',
    sizes: ALL_SIZES,
    defaultSize: 'medium',
    Body: RecentlyUsedWidget,
  },
  {
    id: 'resources-in-use',
    icon: ActivityIcon,
    page: '/resources',
    group: 'resources',
    sizes: ALL_SIZES,
    defaultSize: 'medium',
    Body: ResourcesInUseWidget,
  },
  {
    id: 'resources',
    icon: DatabaseIcon,
    page: '/resources',
    group: 'resources',
    sizes: ['medium', 'large'],
    defaultSize: 'medium',
    hasFields: true,
    Body: ResourcesWidget,
  },
  {
    id: 'my-usage',
    icon: ChartColumnIcon,
    page: '/statistics',
    search: ({ id, canSeeOthers }) => `period=thisYear${canSeeOthers ? `&users=${id}` : ''}`,
    group: 'resources',
    sizes: ALL_SIZES,
    defaultSize: 'medium',
    Body: MyUsageWidget,
  },
  {
    id: 'total-usage',
    icon: ChartNoAxesCombinedIcon,
    page: '/statistics',
    permission: 'resources.reports.export',
    search: () => 'period=thisYear',
    group: 'resources',
    sizes: ALL_SIZES,
    defaultSize: 'medium',
    Body: TotalUsageWidget,
  },
  {
    id: 'users',
    icon: UsersIcon,
    page: '/users',
    group: 'users',
    sizes: ['medium', 'large'],
    defaultSize: 'medium',
    hasFields: true,
    Body: UsersWidget,
    HeaderExtra: UnverifiedUsersChip,
  },
  {
    id: 'billing-balance',
    icon: CreditCardIcon,
    page: '/billing',
    group: 'billing',
    sizes: ['small', 'medium'],
    defaultSize: 'small',
    Body: BalanceWidget,
  },
  {
    id: 'readers',
    icon: ScanLineIcon,
    page: '/attractap/readers',
    group: 'attractap',
    sizes: ['small', 'medium'],
    defaultSize: 'small',
    Body: ReadersWidget,
  },
];
