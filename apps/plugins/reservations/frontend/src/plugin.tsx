// Reservations plugin — frontend half.
//
// Slots: resource.overview (bookings section, keep-or-free question), resource.settings, admin.settings, user.account.
// Dashboard widget: reservations-upcoming (the user's next bookings).
// Routes: /reservations (my bookings), /reservations/manage, /reservations/:id (mail deep link).
import './styles.css';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { CalendarCheckIcon, CalendarClockIcon, CalendarDaysIcon } from 'lucide-react';
import {
  ADMIN_SETTINGS_SLOT,
  RESOURCE_OVERVIEW_SLOT,
  RESOURCE_SETTINGS_SLOT,
  USER_ACCOUNT_SLOT,
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginDashboardWidget,
  type PluginSidebarItem,
  type PluginSlotContribution,
  type ResourceOverviewContribution,
  type ResourceSettingsContribution,
  type ResourceSlotContext,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { PluginStore } from 'react-pluggable';
import { getManageAccess, resetManageAccess } from './api';
import { UpcomingReservationsWidget } from './dashboard/UpcomingReservationsWidget';
import de from './de.json';
import en from './en.json';
import { IcalFeeds } from './ical/IcalFeeds';
import { KeepFreeWatcher } from './overview/KeepFreeWatcher';
import { ReservationsCard } from './overview/ReservationsCard';
import { useReservationsSection } from './overview/useReservationsSection';
import { ManagePage } from './pages/ManagePage';
import { MyReservationsPage } from './pages/MyReservationsPage';
import { ReservationDeepLinkPage } from './pages/ReservationDeepLinkPage';
import { AdminTimezoneSettings } from './settings/AdminTimezoneSettings';
import { ResourceSettingsForm } from './settings/ResourceSettingsForm';
import { settingsItems } from './settings/settingsItems';

// The UI language the app is showing right now (the account's locale once the user is signed in),
// read each time the host asks for items, not the browser/stored guess `detectLanguage()` returns.
const labels = () => (useTranslationState.getState().language === 'de' ? de : en);

export default class ReservationsPlugin implements AttraccessFrontendPlugin {
  // Users who manage reservations: resources.update holders at once, maintainers/introducers
  // once `GET /manage/access` has answered.
  pluginStore!: PluginStore;
  private isManager = false;
  /** Bumped on every auth change, so an answer for an earlier session cannot win. */
  private authGeneration = 0;
  private authUserId: number | undefined;
  private readonly sidebarListeners = new Set<() => void>();

  getPluginName(): string {
    return 'reservations-plugin@0.3.0';
  }

  getDependencies(): string[] {
    return [];
  }

  init(store: PluginStore): void {
    this.pluginStore = store;
  }

  activate(): void {
    // Called when the plugin is installed into the store.
  }

  deactivate(): void {
    // Called when the plugin is uninstalled.
  }

  onApiAuthStateChange(authData: null | AttraccessFrontendPluginAuthData): void {
    const user = authData?.user as { id?: number; effectivePermissions?: string[] } | null | undefined;
    if (user?.id !== this.authUserId) resetManageAccess();
    this.authUserId = user?.id;
    const generation = ++this.authGeneration;
    const direct = user?.effectivePermissions?.includes('resources.update') ?? false;
    if (!user || direct) {
      this.setManager(direct);
      return;
    }
    // Repeated notifications while a probe runs share its request (see getManageAccess).
    void getManageAccess()
      .then(
        ({ isManager }) => isManager,
        () => false,
      )
      .then((isManager) => {
        if (generation === this.authGeneration) this.setManager(isManager);
      });
  }

  /** The host reads the sidebar items again when this changes (it re-reads them on login but not after an async check). */
  onSidebarItemsChange(listener: () => void): () => void {
    this.sidebarListeners.add(listener);
    return () => this.sidebarListeners.delete(listener);
  }

  private setManager(value: boolean): void {
    if (value === this.isManager) return;
    this.isManager = value;
    this.sidebarListeners.forEach((listener) => listener());
  }

  onApiEndpointChange(_endpoint: string): void {
    // no-op
  }

  getRoutes(): RouteConfig[] {
    // Specific paths first; `/reservations/:id` is the mail deep link (needs a session; the host
    // shows its normal login for anonymous visitors and renders the page afterwards).
    return [
      { path: '/reservations', authRequired: true, element: <MyReservationsPage /> },
      { path: '/reservations/manage', authRequired: true, element: <ManagePage /> },
      { path: '/reservations/:id', authRequired: true, element: <ReservationDeepLinkPage /> },
    ];
  }

  getSidebarItems(): PluginSidebarItem[] {
    const text = labels().sidebar;
    const items: PluginSidebarItem[] = [
      { label: text.my, path: '/reservations', icon: <CalendarClockIcon className="rv:w-5 rv:h-5" /> },
    ];
    if (this.isManager) {
      items.push({
        label: text.manage,
        path: '/reservations/manage',
        icon: <CalendarCheckIcon className="rv:size-4" />,
      });
    }
    return items;
  }

  getDashboardWidgets(): PluginDashboardWidget[] {
    const text = labels().dashboard;
    return [
      {
        id: 'reservations-upcoming',
        title: text.title,
        description: text.description,
        icon: <CalendarDaysIcon className="rv:w-5 rv:h-5" />,
        href: '/reservations',
        group: text.group,
        keywords: text.keywords,
        sizes: ['small', 'medium', 'large'],
        defaultSize: 'medium',
        render: (props) => <UpcomingReservationsWidget {...props} />,
      },
    ];
  }

  getSlotContributions(): PluginSlotContribution[] {
    const text = labels().slots;
    const overview: ResourceOverviewContribution = {
      slotId: RESOURCE_OVERVIEW_SLOT,
      key: 'reservations-overview',
      zone: 'schedule',
      audience: 'everyone',
      title: text.overview,
      icon: <CalendarCheckIcon className="rv:size-4" />,
      useSection: ({ resourceId }) => useReservationsSection(resourceId),
      render: ({ resourceId }) => <ReservationsCard resourceId={resourceId} />,
    };
    // No zone: always mounted, so the question shows while the section is closed.
    const keepFree: PluginSlotContribution<ResourceSlotContext> = {
      slotId: RESOURCE_OVERVIEW_SLOT,
      key: 'reservations-keep-free',
      render: ({ resourceId }) => <KeepFreeWatcher resourceId={resourceId} />,
    };
    const settings: ResourceSettingsContribution = {
      slotId: RESOURCE_SETTINGS_SLOT,
      key: 'reservations-settings',
      title: text.settings,
      // Hosts that do not know settingsItems show this form as one entry.
      render: ({ resourceId }) => <ResourceSettingsForm resourceId={resourceId} />,
      groupLabel: labels().settingsItems.groupLabel,
      settingsItems: settingsItems(),
    };
    const admin: PluginSlotContribution = {
      slotId: ADMIN_SETTINGS_SLOT,
      key: 'reservations-admin',
      title: text.admin,
      render: () => <AdminTimezoneSettings />,
    };
    const account: PluginSlotContribution = {
      slotId: USER_ACCOUNT_SLOT,
      key: 'reservations-account',
      title: text.account,
      render: () => <IcalFeeds />,
    };
    return [overview, keepFree, settings, admin, account];
  }
}
