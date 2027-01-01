import React, { useState, useCallback, useEffect } from 'react';
import { cn } from '@heroui/react';
import { PageHeaderTitleProvider } from '@attraccess/plugins-frontend-ui';
import { Sidebar } from './sidebar/index';
import { MobileAppBar } from './mobile/MobileAppBar';
import { MobileNavigation } from './mobile/MobileNavigation';
import { DonationPrompt } from '../../components/DonationPrompt';
import { UpdateNotificationBanner } from '../../components/UpdateNotificationBanner';
import { PluginRestartBanner } from '../../components/PluginRestartBanner';
import { SystemAlertBanner } from '../../components/SystemAlertBanner';
import { LicenseMissingBanner } from '../../components/LicenseMissingBanner';
import { ServerNotAvailable } from '../serverNotAvailable';
import { useLiveTransactionUpdates } from '../billing/dashboard/summary/live-updates';
import { useQueryClient } from '@tanstack/react-query';
import { UseGetBillingBalanceKeyFn, useGetBillingTransactionsKey } from '@attraccess/react-query-client';
import { useAuth } from '../../hooks/useAuth';
import { useMediaQuery } from '../../hooks/useIsDesktop';
import { useToastPlacementStore } from '../../stores/toastPlacement.store';
import { usePtrStore } from '../../stores/ptr.store';
import { GlobalMessagingLive } from '../messaging/GlobalMessagingLive';
import { GlobalSystemNotificationsLive } from '../notifications/GlobalSystemNotificationsLive';
import { GlobalPushNotifications } from '../notifications/GlobalPushNotifications';
import { NotificationCentreDrawer } from '../notifications/centre/NotificationCentreDrawer';
import { NotificationCentreLive } from '../notifications/centre/NotificationCentreLive';
import { useModuleLicense } from '../../components/licenseRefusal/useModuleLicense';

interface LayoutProps {
  children: React.ReactNode;
  /** The page fills the area without padding and scrolls inside itself (`fullHeight` of its route). */
  isFullHeight?: boolean;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'attraccess.sidebar-collapsed';

export function Layout({ children, isFullHeight = false }: LayoutProps) {
  const { setPullToRefreshIsEnabled } = usePtrStore();
  const setIsBottomTaken = useToastPlacementStore((state) => state.setIsBottomTaken);
  // Such a page is dragged around in, and a finger pulled down would reload it. Its buttons are at the very bottom.
  useEffect(() => {
    if (!isFullHeight) return;
    setPullToRefreshIsEnabled(false);
    setIsBottomTaken(true);
    return () => {
      setPullToRefreshIsEnabled(true);
      setIsBottomTaken(false);
    };
  }, [isFullHeight, setPullToRefreshIsEnabled, setIsBottomTaken]);

  // The md breakpoint, as the query Tailwind's md: classes use, so the layout and the CSS switch together. Read
  // synchronously, so the first paint is already the right layout.
  const isDesktop = useMediaQuery('(min-width: 48rem)');

  // Desktop-only: collapse the sidebar to an icon rail for more content space
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const toggleCollapsed = useCallback(() => {
    setIsCollapsed((prev) => {
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(!prev));
      } catch {
        // Keep the sidebar usable in memory when browser storage is unavailable.
      }
      return !prev;
    });
  }, []);

  const { user: currentUser, isAuthenticated, needsTwoFactorSetup } = useAuth();
  const queryClient = useQueryClient();

  const onLiveTransactionUpdate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: [useGetBillingTransactionsKey] });
    queryClient.invalidateQueries({
      queryKey: UseGetBillingBalanceKeyFn({ path: { userId: currentUser?.id ?? 0 } }),
    });
  }, [currentUser, queryClient]);

  // Only connect to SSE when authenticated to avoid 401 errors on unauthenticated pages
  const hasBilling = useModuleLicense('billing').status === 'licensed';
  useLiveTransactionUpdates({
    onUpdate: onLiveTransactionUpdate,
    enabled: hasBilling && isAuthenticated && !needsTwoFactorSetup,
  });

  if (!isAuthenticated) {
    return (
      <div className="bg-background h-[var(--vvh,100dvh)] min-h-0 flex flex-col overflow-y-auto app-scroll-container">
        <ServerNotAvailable />
        {children}
      </div>
    );
  }

  // --vvh tracks the visually-visible height, so the shell shrinks when the mobile
  // keyboard opens instead of leaving bottom-anchored UI underneath it.
  // The side and bottom insets are zero except on devices with a notch or home indicator (viewport-fit=cover).
  return (
    <PageHeaderTitleProvider>
      <div
        className="flex h-[var(--vvh,100dvh)] min-h-0 bg-background md:pb-[env(safe-area-inset-bottom)] md:pl-[env(safe-area-inset-left)] md:pr-[env(safe-area-inset-right)]"
        data-app-shell
      >
        {isDesktop && <Sidebar isCollapsed={isCollapsed} toggleCollapsed={toggleCollapsed} />}

        {/* Main Content */}
        {/* min-w-0: without it this flex item keeps min-width:auto and wide content
            (e.g. the resource detail tab bar) pushes the column past the viewport
            instead of scrolling inside it. */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {!isDesktop && <MobileAppBar />}

          {/* overflow-hidden: stacked banners on a short screen must not push the page over the tab bar. */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden max-md:pl-[env(safe-area-inset-left)] max-md:pr-[env(safe-area-inset-right)]">
            {/* Update notification banner (admins only) */}
            <UpdateNotificationBanner />

            {/* Plugin changes waiting for a restart (plugin administrators only) */}
            <PluginRestartBanner />

            {/* Open system alerts (only for the people who can fix them) */}
            {!needsTwoFactorSetup && <SystemAlertBanner />}

            {/* No valid license (everyone who is signed in) */}
            {!needsTwoFactorSetup && <LicenseMissingBanner />}

            {/* Server unavailable inline notice */}
            <ServerNotAvailable />

            <GlobalMessagingLive enabled={isAuthenticated && !needsTwoFactorSetup} />
            <GlobalSystemNotificationsLive enabled={isAuthenticated && !needsTwoFactorSetup} />
            <GlobalPushNotifications enabled={isAuthenticated && !needsTwoFactorSetup} userId={currentUser?.id} />
            <NotificationCentreLive enabled={isAuthenticated && !needsTwoFactorSetup} />
            <NotificationCentreDrawer />

            {/* Page Content. While the install card floats over the bottom, extra room lets the last controls scroll
                above it. */}
            <main
              data-vt-page
              className={cn(
                'flex-1 min-h-0 bg-background [:root:has([data-install-banner])_&]:pb-[calc(10rem+env(safe-area-inset-bottom))]',
                isFullHeight ? 'overflow-hidden' : 'overflow-auto p-4 md:p-6 lg:p-8 app-scroll-container',
              )}
            >
              {children}
            </main>
          </div>

          {!isDesktop && <MobileNavigation />}

          {/* Global donation prompt for eligible users */}
          <DonationPrompt />
        </div>
      </div>
    </PageHeaderTitleProvider>
  );
}
