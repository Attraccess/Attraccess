import { useMessagingGetUnreadCount } from '@attraccess/react-query-client';
import { useMemo } from 'react';
import { useLicensedModules } from '../../../components/licenseRefusal/useLicensedModules';
import {
  ChartColumnIcon,
  CreditCardIcon,
  DatabaseIcon,
  FileSpreadsheetIcon,
  FolderIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  MonitorSmartphoneIcon,
  NfcIcon,
  ScanLineIcon,
  Settings2Icon,
  ServerIcon,
  UsersIcon,
  LucideProps,
  BookOpenIcon,
  BoxIcon,
  BugIcon,
  ClipboardListIcon,
  GiftIcon,
  LightbulbIcon,
  PackageIcon,
  PlugIcon,
  WorkflowIcon,
} from 'lucide-react';
import { BalenaIcon } from '../../balena/balena-icon';
import { getBaseUrl } from '../../../api/index';
import newGithubIssueUrl from 'new-github-issue-url';
import { useAuth } from '../../../hooks/useAuth';
import { useNow } from '../../../hooks/useNow';
import de from '../sidebarItems.de.json';
import en from '../sidebarItems.en.json';
import { useTranslations } from '@attraccess/plugins-frontend-ui';

export type SidebarItem = {
  path: string;
  icon: React.FunctionComponent<LucideProps>;
  translationKey?: string;
  isExternal?: boolean;
  isGroup?: false;
  licenseModule?: string;
  badgeCount?: number;
  /** Entry displays the unread-message count. Set on the entry so the badge never keys off a path string. */
  showsUnreadCount?: true;
};

export type SidebarItemGroup = {
  isGroup: true;
  icon: React.FunctionComponent<LucideProps>;
  items: SidebarItem[];
  translationKey: string;
  licenseModule?: string;
};

// Takes LucideProps like every other sidebar icon, so callers can size it the same way. `size` is
// lucide-only and would land on the <svg> as an invalid attribute, so it is translated here.
export const BalenaSidebarIcon = ({ size = 16, ...props }: LucideProps) => (
  <BalenaIcon {...props} width={size} height={size} />
);

/**
 * The bottom nav tree. Split out of the hook so sidebarItems.spec.tsx can check it for icon
 * collisions against SIDEBAR_ITEMS — both trees render in the same sidebar at the same time.
 * The two GitHub issue URLs are the only parts that need the hook's context.
 */
export const buildSidebarEndItems = (
  reportBugUrl: string,
  requestFeatureUrl: string,
): (SidebarItem | SidebarItemGroup)[] => {
  return [
    {
      isGroup: true,
      // A child's glyph rather than an envelope: Feedback opens GitHub issues, it does not send mail.
      icon: LightbulbIcon,
      translationKey: 'feedback',
      items: [
        {
          path: reportBugUrl,
          icon: BugIcon,
          translationKey: 'reportBug',
          isExternal: true,
        },
        {
          path: requestFeatureUrl,
          icon: LightbulbIcon,
          translationKey: 'requestFeature',
          isExternal: true,
        },
      ],
    },
    {
      path: '/dependencies',
      icon: PackageIcon,
      translationKey: 'dependencies',
    },
    {
      path: '/changelog',
      icon: GiftIcon,
      translationKey: 'changelog',
    },
    {
      isGroup: true,
      icon: BookOpenIcon,
      translationKey: 'docsAndTools',
      items: [
        {
          path: getBaseUrl() + '/docs',
          icon: BookOpenIcon,
          translationKey: 'docs',
          isExternal: true,
        },
        {
          path: '/printables',
          icon: BoxIcon,
          translationKey: 'printables',
        },
      ],
    },
  ] as (SidebarItem | SidebarItemGroup)[];
};

export const useSidebarEndItems = () => {
  const { user } = useAuth();

  const { t } = useTranslations({
    en,
    de,
  });

  const now = useNow();

  const url = new URL(window.location.href);
  url.hostname = 'redacted.hostname';

  const reportBugUrl = newGithubIssueUrl({
    user: 'Attraccess',
    repo: 'Attraccess',
    title: t('reportBug.title'),
    labels: ['bug'],
    body: t('reportBug.body', {
      browser: navigator.userAgent,
      screenWidth: window.innerWidth,
      screenHeight: window.innerHeight,
      time: now.toISOString(),
      userId: user?.id || t('notLoggedIn'),
      url: url.toString(),
    }),
  });

  const requestFeatureUrl = newGithubIssueUrl({
    user: 'Attraccess',
    repo: 'Attraccess',
    title: t('requestFeature.title'),
    labels: ['enhancement'],
    body: t('requestFeature.body', {
      browser: navigator.userAgent,
      screenWidth: window.innerWidth,
      screenHeight: window.innerHeight,
      time: now.toISOString(),
      userId: user?.id || t('notLoggedIn'),
      url: url.toString(),
    }),
  });

  return buildSidebarEndItems(reportBugUrl, requestFeatureUrl);
};

/**
 * The navigation tree. Groups are named after what an operator is looking for, never after
 * the absence of a better name. Everything an operator configures about this installation now
 * lives behind the single "Settings" entry and its rail, so the former "Notifications" and
 * "Instance" groups are gone and "Users & Access" is back to one entry: the user list.
 *
 * Every navigable entry carries a distinct icon; group headers may reuse their most
 * representative child's glyph since they only expand/collapse. Guarded by sidebarItems.spec.tsx.
 */
export const SIDEBAR_ITEMS: (SidebarItem | SidebarItemGroup)[] = [
  {
    // The user's own pinned pages and resources. Every other internal entry here and in
    // buildSidebarEndItems can be pinned; the API keeps that list in dashboard-items.ts.
    translationKey: 'dashboard',
    path: '/dashboard',
    icon: LayoutDashboardIcon,
  },
  {
    translationKey: 'resources',
    path: '/resources',
    icon: DatabaseIcon,
  },
  {
    translationKey: 'projects',
    path: '/projects',
    icon: FolderIcon,
  },
  {
    translationKey: 'messages',
    path: '/messages',
    icon: MessageSquareIcon,
    showsUnreadCount: true,
  },
  {
    translationKey: 'attractap',
    path: '/attractap/nfc-cards',
    icon: NfcIcon,
    licenseModule: 'attractap',
  },
  {
    path: '/billing',
    translationKey: 'billing',
    icon: CreditCardIcon,
    licenseModule: 'billing',
  },
  {
    // Everybody sees their own figures; the figures of all members are a tab inside, for resources.reports.export.
    path: '/statistics',
    translationKey: 'statistics',
    icon: ChartColumnIcon,
  },
  {
    // Sits next to Billing rather than in a group: it is resources.reports.export while every other
    // admin page here is system.settings.manage, and a group spanning two permissions shows
    // different operators different, incoherent versions of itself.
    path: '/csv-export',
    translationKey: 'csvExport',
    icon: FileSpreadsheetIcon,
  },
  {
    // Who can log in. What they're allowed to do — roles, login security, SSO — is configuration,
    // and lives in Settings with the rest of it.
    path: '/users',
    translationKey: 'users',
    icon: UsersIcon,
  },
  {
    // Hardware and fleets this instance talks to.
    translationKey: 'devices',
    isGroup: true,
    icon: MonitorSmartphoneIcon,
    items: [
      {
        // Everything flows can read and switch, whichever plugin it comes from.
        path: '/devices',
        translationKey: 'allDevices',
        icon: PlugIcon,
      },
      {
        path: '/attractap/readers',
        translationKey: 'attractapReaders',
        icon: ScanLineIcon,
        licenseModule: 'attractap',
      },
      {
        // Not hardware, but the automation across all of it; resources.update like the MQTT servers beside it.
        path: '/devices/flows',
        translationKey: 'globalFlows',
        icon: WorkflowIcon,
      },
      {
        // Forms that apply to one resource, a group or every resource; resources.update like the flows above.
        path: '/forms',
        translationKey: 'forms',
        icon: ClipboardListIcon,
      },
      {
        path: '/devices/mqtt/servers',
        translationKey: 'mqttServers',
        icon: ServerIcon,
      },
      {
        path: '/balena',
        translationKey: 'balena',
        icon: BalenaSidebarIcon,
        licenseModule: 'balena',
      },
    ],
  },
  {
    // One way in to everything about this installation: its configuration, extensions and health.
    path: '/settings',
    translationKey: 'settings',
    icon: Settings2Icon,
  },
];

export function useSidebarItems(): (SidebarItem | SidebarItemGroup)[] {
  const { isModuleLicensed } = useLicensedModules();
  const { data: unread } = useMessagingGetUnreadCount();

  const allItems = useMemo(() => {
    return SIDEBAR_ITEMS.map((item) => ('showsUnreadCount' in item ? { ...item, badgeCount: unread?.total } : item));
  }, [unread?.total]);

  return useMemo(() => {
    const itemsMatchingLicense = [] as typeof allItems;

    allItems.forEach((item) => {
      if (item.licenseModule && !isModuleLicensed(item.licenseModule)) {
        return;
      }

      if (!item.isGroup) {
        itemsMatchingLicense.push(item);
        return;
      }

      const itemChildrenMatchingLicense = (item as SidebarItemGroup).items.filter((item) => {
        if (item.licenseModule && !isModuleLicensed(item.licenseModule)) {
          return false;
        }

        return true;
      });

      if (itemChildrenMatchingLicense.length === 0) {
        return;
      }

      itemsMatchingLicense.push({
        ...item,
        items: itemChildrenMatchingLicense,
      });
    });

    return itemsMatchingLicense;
  }, [allItems, isModuleLicensed]);
}
