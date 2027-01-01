// Layout shell for resource detail pages with persistent tab navigation bar
// FEATURE: ATT-386 Resource details page full redesign tabbed hub layout

import { useParams, Outlet, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Button, cn } from '@heroui/react';
import {
  ArrowLeft,
  Settings2Icon,
  QrCodeIcon,
  Trash,
  Gauge,
  History as HistoryIcon,
  Users,
  WrenchIcon,
  RotateCwIcon,
  ChartColumnIcon,
} from 'lucide-react';
import { memo, ReactNode, JSX, useRef, useState } from 'react';
import { ResourceQrCode } from '../qrcode/index';
import { ResourceHealthWarning } from '../health-state/index';
import { ResourceTabKey, useResourceTabs } from './useResourceTabs';
import { useAuth } from '../../../../hooks/useAuth';
import { useToastMessage } from '../../../../components/toastProvider';
import { useDeleteOneResource, useGetOneResourceById, useGetAllResourcesKey } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { PageAction, RoutedTabs, StatusAlert, activeRoutedTab, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQrCodeAction } from '../useQrCodeAction';
import { LinkStartContext } from '../../usage/hooks/LinkStartContext';
import de from '../resourceDetails.de.json';
import en from '../resourceDetails.en.json';
import { NeedsAttentionButton } from '../overview/components/NeedsAttentionButton';
import { OverviewSectionsProvider } from '../overview/model/OverviewSectionsProvider';
import { ReleaseDeniedToaster } from '../ReleaseDeniedToaster';
import { ResourceHeader } from './ResourceHeader';
import { ResourceLoadingSkeleton } from './ResourceLoadingSkeleton';
import { useCachedListResource } from './useCachedListResource';
import { useResourcePinAction } from './useResourcePinAction';
import { isForbiddenError } from '../../../../api/isForbiddenError';
import { isNotFoundError } from '../../../../api/isNotFoundError';
import { useLastQueryError } from '../../../../api/useLastQueryError';

/** How often the page asks again while the resource could not be loaded for a reason other than 404/403. */
export const RESOURCE_LOAD_RETRY_INTERVAL_MS = 10_000;

// A machine hidden from the viewer answers 404 (ATT-843), so 403 and 404 both mean "not found" here.
const isMissingResourceError = (error: unknown) => isNotFoundError(error) || isForbiddenError(error);

export const TAB_ICONS: Record<ResourceTabKey, JSX.Element> = {
  overview: <Gauge className="w-4 h-4" />,
  history: <HistoryIcon className="w-4 h-4" />,
  people: <Users className="w-4 h-4" />,
  maintenance: <WrenchIcon className="w-4 h-4" />,
  settings: <Settings2Icon className="w-4 h-4" />,
};

function ResourceTabsLayoutComponent({ children }: { children?: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const resourceId = Number.parseInt(id ?? '', 10);

  if (!Number.isFinite(resourceId)) {
    return <Navigate to="/resources" replace />;
  }

  // Keyed: a QR start and its dialogs belong to the resource of the link, not to the next one opened.
  return (
    <ResourceTabsLayoutInner key={resourceId} resourceId={resourceId}>
      {children}
    </ResourceTabsLayoutInner>
  );
}

function ResourceTabsLayoutInner({ resourceId, children }: { resourceId: number; children?: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const { hasPermission } = useAuth();
  const { success, error: showError } = useToastMessage();
  const { confirmationDialog, isStarting: isLinkStarting } = useQrCodeAction({ resourceId });

  const { t } = useTranslations({ en, de });

  const canUpdateResources = hasPermission('resources.update');
  const canDeleteResources = hasPermission('resources.delete');

  const {
    data: resource,
    isPending: isPendingResource,
    error: resourceError,
    isFetching: isFetchingResource,
    refetch: refetchResource,
  } = useGetOneResourceById({ path: { id: resourceId } }, undefined, {
    // Keep asking while the API is unreachable or failing, so the page recovers on its own (ATT-1333).
    refetchInterval: (query) =>
      query.state.error && !isMissingResourceError(query.state.error) ? RESOURCE_LOAD_RETRY_INTERVAL_MS : false,
  });

  // Kept through retries and polls, which clear `error` while they run.
  const loadError = useLastQueryError(resourceError, resource !== undefined, resourceId);

  const deleteResource = useDeleteOneResource();

  const qrOpenRef = useRef<() => void>(() => undefined);

  const { tabs, canManageMaintenance } = useResourceTabs(resourceId);
  const pinAction = useResourcePinAction(resourceId);

  const activeTabKey = activeRoutedTab(tabs, `/resources/${resourceId}`, location.pathname)?.key ?? 'overview';

  const handleDelete = async () => {
    if (!canDeleteResources) return;
    try {
      await deleteResource.mutateAsync({ path: { id: resourceId } });
      success({
        title: t('actions.deleteSuccess.title'),
        description: t('actions.deleteSuccess.description', { name: resource?.name }),
      });
      queryClient.invalidateQueries({ queryKey: [useGetAllResourcesKey] });
      navigate('/resources');
    } catch (err) {
      showError({
        title: t('actions.deleteError.title'),
        description: t('actions.deleteError.description'),
      });
      throw err;
    }
  };

  const seed = useCachedListResource(resourceId);
  // Once the page has shown its skeleton, the content fades in when the data arrives (Calm and Full).
  const [sawSkeleton, setSawSkeleton] = useState(false);
  // `isPending`, not `isLoading`: an offline browser pauses the query (pending, not fetching).
  const isLoadingSkeleton = isPendingResource && !loadError;
  if (isLoadingSkeleton && !sawSkeleton) setSawSkeleton(true);

  if (isLoadingSkeleton) {
    return <ResourceLoadingSkeleton resourceId={resourceId} seed={seed} />;
  }

  // A failed background refetch keeps the loaded page; only an unloaded resource shows the load error.
  if (loadError && !resource && !isMissingResourceError(loadError)) {
    return (
      <div
        className="max-w-xl mx-auto px-4 flex flex-col items-center justify-center gap-4 min-h-screen"
        data-cy="resource-details-load-error"
      >
        <StatusAlert status="danger" title={t('error.loadFailed.title')}>
          {t('error.loadFailed.description')}
        </StatusAlert>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant="secondary"
            isPending={isFetchingResource}
            onPress={() => void refetchResource()}
            data-cy="resource-details-retry-button"
          >
            <RotateCwIcon className="w-4 h-4" />
            {t('error.loadFailed.retry')}
          </Button>
          <Button variant="ghost" onPress={() => navigate('/resources')} data-cy="back-to-resources-button">
            <ArrowLeft className="w-4 h-4" />
            {t('error.resourceNotFound.backToResources')}
          </Button>
        </div>
      </div>
    );
  }

  if (isMissingResourceError(resourceError) || !resource) {
    return (
      <div className="max-w-7xl mx-auto px-4 flex flex-col items-center justify-center min-h-screen">
        <h2 className="text-xl font-semibold mb-2">{t('error.resourceNotFound.title')}</h2>
        <p className="text-gray-500 mb-4">{t('error.resourceNotFound.description')}</p>
        <Button variant="ghost" onPress={() => navigate('/resources')} data-cy="back-to-resources-button">
          <ArrowLeft className="w-4 h-4" />
          {t('error.resourceNotFound.backToResources')}
        </Button>
      </div>
    );
  }

  const overflowActions: PageAction[] = [
    pinAction,
    {
      key: 'statistics',
      label: t('actions.statistics'),
      icon: <ChartColumnIcon className="w-4 h-4" />,
      isHidden: !hasPermission('resources.reports.export'),
      onPress: () => navigate(`/statistics?resources=${resourceId}`),
      dataCy: 'resource-statistics-button',
    },
    {
      key: 'qr',
      label: t('actions.qrCode'),
      icon: <QrCodeIcon className="w-4 h-4" />,
      isHidden: !canUpdateResources,
      onPress: () => qrOpenRef.current(),
      dataCy: 'qr-code-button',
    },
    {
      key: 'delete',
      label: t('actions.delete'),
      icon: <Trash className="w-4 h-4" />,
      variant: 'destructive',
      isHidden: !canDeleteResources,
      onPress: handleDelete,
      confirm: {
        title: t('actions.deleteConfirm.title', { name: resource.name }),
        message: t('actions.deleteConfirm.message'),
        'data-cy': 'delete-confirmation-modal',
        confirmDataCy: 'delete-button',
        cancelDataCy: 'cancel-button',
      },
      dataCy: 'delete-resource-button',
    },
  ];

  return (
    // Keyed per resource, so another resource never shows this one's section states.
    <OverviewSectionsProvider key={resourceId} resourceId={resourceId}>
      <div className="flex flex-col h-full min-h-0">
        {/* The header is already on screen (from the list cache) while loading, so it stays; only the body fades in. */}
        <ResourceHeader resource={resource} actions={overflowActions} moreActionsLabel={t('actions.moreLabel')} />

        <div className={cn('flex flex-col flex-1 min-h-0', sawSkeleton && 'motion-fade-in')}>
          {/* Maintenance managers get the same entries, with their fix button, in "Needs attention". */}
          {!canManageMaintenance && (
            <div className="mt-4 empty:hidden">
              <ResourceHealthWarning resourceId={resourceId} />
            </div>
          )}

          <div className="mt-4 mb-4 flex items-center gap-3">
            <RoutedTabs
              className="min-w-0 flex-1"
              items={tabs.map((tab) => ({
                key: tab.key,
                label: t(tab.translationKey),
                icon: TAB_ICONS[tab.key],
                path: tab.path,
              }))}
              basePath={`/resources/${resourceId}`}
              fallbackKey="overview"
              aria-label={t('tabs.mobilePickerLabel')}
              data-cy="resource-tabs"
            />
            <NeedsAttentionButton />
          </div>

          {/* p-px keeps the 1px outline of cards, drawn as a box shadow, from being cut at the scroll edge. */}
          <div className="flex-1 min-h-0 overflow-auto p-px">
            <LinkStartContext.Provider value={isLinkStarting}>{children ?? <Outlet />}</LinkStartContext.Provider>
          </div>
        </div>
        {confirmationDialog}
        <ReleaseDeniedToaster resourceId={resourceId} resourceName={resource.name} />

        {canUpdateResources && (
          <ResourceQrCode
            resourceId={resourceId}
            renderTrigger={(onOpen) => {
              qrOpenRef.current = onOpen;
              return null;
            }}
          />
        )}

        {tabs.find((tab) => tab.key === activeTabKey) ? null : <Navigate to={`/resources/${resourceId}`} replace />}
      </div>
    </OverviewSectionsProvider>
  );
}

export const ResourceTabsLayout = memo(ResourceTabsLayoutComponent);
