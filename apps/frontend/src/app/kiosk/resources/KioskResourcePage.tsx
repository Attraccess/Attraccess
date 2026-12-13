import { useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Skeleton, Spinner } from '@heroui/react';
import { ArrowLeftIcon } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { KioskLogin } from '../login/KioskLogin';
import { OverviewSectionsProvider } from '../../resources/details/overview/model/OverviewSectionsProvider';
import { ResourceOverviewTab } from '../../resources/details/overview/ResourceOverviewTab';
import { StatusChip } from '../../resources/details/overview/components/StatusChip';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceImage } from '../../../components/ResourceImage';
import { ResourceBodySkeleton } from '../../resources/details/layout/ResourceBodySkeleton';
import { useCachedListResource } from '../../resources/details/layout/useCachedListResource';
import { ReleaseDeniedToaster } from '../../resources/details/ReleaseDeniedToaster';
import en from './KioskResourcePage.en.json';
import de from './KioskResourcePage.de.json';

function KioskResourceContent({ resourceId }: { resourceId: number }) {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const deviceId = params.get('deviceId');
  const autoLogoff = params.get('autoLogoff');
  const { data: resource, isLoading } = useGetOneResourceById({ path: { id: resourceId } });

  const seed = useCachedListResource(resourceId);
  // Once the page has shown its skeleton, the content fades in when the data arrives (Calm and Full).
  const [sawSkeleton, setSawSkeleton] = useState(false);
  if (isLoading && !sawSkeleton) setSawSkeleton(true);

  // It needs no resource data, so the skeleton shows it too and the page does not move down when the data arrives.
  const backButton = deviceId ? (
    <Button
      variant="secondary"
      className="mb-4"
      onPress={() => navigate(`/kiosk/companion?deviceId=${deviceId}${autoLogoff ? `&autoLogoff=${autoLogoff}` : ''}`)}
    >
      <ArrowLeftIcon className="w-4 h-4" />
      {t('backToResources')}
    </Button>
  ) : null;

  if (isLoading) {
    return (
      <div
        className="w-full max-w-3xl mx-auto"
        role="status"
        aria-busy="true"
        data-cy="kiosk-resource-loading-skeleton"
      >
        <span className="sr-only">{t('loading')}</span>
        {backButton}
        <div className="flex items-center gap-4 mb-8">
          {seed ? (
            <ResourceImage
              imageFilename={seed.imageFilename}
              name={seed.name}
              className="w-14 h-14 rounded-xl"
              iconClassName="w-8 h-8"
            />
          ) : (
            <Skeleton className="size-14 rounded-xl" />
          )}
          {seed ? (
            <div>
              <h1 className="text-2xl font-bold">{seed.name}</h1>
              {seed.description && <p className="text-default-500 text-sm mt-1">{seed.description}</p>}
            </div>
          ) : (
            <Skeleton className="h-7 w-56 rounded-lg" />
          )}
        </div>
        <ResourceBodySkeleton />
      </div>
    );
  }

  if (!resource) {
    return <div className="text-center text-muted-foreground py-12">{t('notFound')}</div>;
  }

  return (
    <div className={sawSkeleton ? 'w-full max-w-3xl mx-auto motion-fade-in' : 'w-full max-w-3xl mx-auto'}>
      {backButton}
      <div className="flex items-center gap-4 mb-8">
        <ResourceImage
          imageFilename={resource.imageFilename}
          name={resource.name}
          className="w-14 h-14 rounded-xl"
          iconClassName="w-8 h-8"
        />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{resource.name}</h1>
            {/* The action card leaves out its own session chip, as on the resource page. */}
            <StatusChip resourceId={resourceId} />
          </div>
          {resource.description && <p className="text-default-500 text-sm mt-1">{resource.description}</p>}
        </div>
      </div>

      <ReleaseDeniedToaster resourceId={resourceId} resourceName={resource.name} />
      <OverviewSectionsProvider resourceId={resourceId}>
        <ResourceOverviewTab />
      </OverviewSectionsProvider>
    </div>
  );
}

export function KioskResourcePage() {
  const { id } = useParams<{ id: string }>();
  const resourceId = Number.parseInt(id ?? '', 10);
  const { isAuthenticated, isInitialized } = useAuth();

  if (!Number.isFinite(resourceId)) {
    return <Navigate to="/" replace />;
  }

  if (!isInitialized) {
    return (
      <div className="flex items-center justify-center min-h-64">
        <Spinner color="accent" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <KioskLogin />;
  }

  return <KioskResourceContent resourceId={resourceId} />;
}
