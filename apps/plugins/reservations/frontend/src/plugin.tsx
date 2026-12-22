// Reservations plugin — frontend half.
//
// Slots: resource.overview (bookings section, keep-or-free question), resource.settings, user.account.
// Dashboard widget: reservations-upcoming (the user's next bookings).
// Routes: /reservations (calendar), /reservations/approvals (managers), /reservations/manage (old link: redirects),
// /reservations/:id (mail deep link).
import './styles.css';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { CalendarCheckIcon, CalendarClockIcon, CalendarDaysIcon } from 'lucide-react';
import {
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
import { Navigate } from 'react-router-dom';
import { resetManageAccess } from './api';
import { UpcomingReservationsWidget } from './dashboard/UpcomingReservationsWidget';
import de from './de.json';
import en from './en.json';
import { IcalFeeds } from './ical/IcalFeeds';
import { KeepFreeWatcher } from './overview/KeepFreeWatcher';
import { ReservationsCard } from './overview/ReservationsCard';
import { useReservationsSection } from './overview/useReservationsSection';
import { ReservationDeepLinkPage } from './pages/ReservationDeepLinkPage';
import { ReservationsPage } from './pages/ReservationsPage';
import { ResourceSettingsForm } from './settings/ResourceSettingsForm';
import { settingsItems } from './settings/settingsItems';

// The UI language the app is showing right now (the account's locale once the user is signed in),
// read each time the host asks for items, not the browser/stored guess `detectLanguage()` returns.
const labels = () => (useTranslationState.getState().language === 'de' ? de : en);

export default class ReservationsPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;
  private authUserId: number | undefined;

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
    // A new user never receives the previous user's answer to "do I manage anything?".
    const user = authData?.user as { id?: number } | null | undefined;
    if (user?.id !== this.authUserId) resetManageAccess();
    this.authUserId = user?.id;
  }

  onApiEndpointChange(_endpoint: string): void {
    // no-op
  }

  getRoutes(): RouteConfig[] {
    // Specific paths first; `/reservations/:id` is the mail deep link (needs a session; the host
    // shows its normal login for anonymous visitors and renders the page afterwards).
    return [
      { path: '/reservations', authRequired: true, element: <ReservationsPage tab="calendar" /> },
      { path: '/reservations/approvals', authRequired: true, element: <ReservationsPage tab="approvals" /> },
      // The former manager page; mails and bookmarks may still point here.
      { path: '/reservations/manage', authRequired: true, element: <Navigate to="/reservations/approvals" replace /> },
      { path: '/reservations/:id', authRequired: true, element: <ReservationDeepLinkPage /> },
    ];
  }

  getSidebarItems(): PluginSidebarItem[] {
    // One entry for everyone; managers find the approvals as a tab of the same page.
    return [
      {
        label: labels().sidebar.reservations,
        path: '/reservations',
        icon: <CalendarClockIcon className="rv:w-5 rv:h-5" />,
      },
    ];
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
    const account: PluginSlotContribution = {
      slotId: USER_ACCOUNT_SLOT,
      key: 'reservations-account',
      title: text.account,
      render: () => <IcalFeeds />,
    };
    return [overview, keepFree, settings, account];
  }
}
