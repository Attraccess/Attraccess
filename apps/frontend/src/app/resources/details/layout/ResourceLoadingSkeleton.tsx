import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Resource } from '@attraccess/react-query-client';
import { Skeleton } from '@heroui/react';
import { filenameToUrl } from '../../../../api';
import de from '../resourceDetails.de.json';
import en from '../resourceDetails.en.json';
import { ResourceBodySkeleton } from './ResourceBodySkeleton';
import { useMorphName } from '../../../../utils/page-transitions/useMorphName';

/**
 * The resource page while its own request is out: the header from the list the user came from when it is cached (else a
 * header skeleton), then tabs and an overview-shaped body as skeletons. No centred spinner.
 */
export function ResourceLoadingSkeleton({ resourceId, seed }: Readonly<{ resourceId: number; seed?: Resource }>) {
  const { t } = useTranslations({ en, de });
  const morph = useMorphName(resourceId);

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      role="status"
      aria-busy="true"
      data-cy="resource-details-loading-skeleton"
    >
      <span className="sr-only">{t('loading')}</span>
      {seed ? (
        <PageHeader
          title={seed.name}
          subtitle={seed.description || undefined}
          backTo="/resources"
          noMargin
          thumbnailSrc={seed.imageFilename ? filenameToUrl(seed.imageFilename) : undefined}
          thumbnailAlt={seed.name}
          thumbnailTransitionName={morph.thumbnail}
          titleTransitionName={morph.title}
        />
      ) : (
        <div className="flex items-center gap-3" data-cy="resource-details-header-skeleton">
          <Skeleton className="size-12 rounded-lg" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-7 w-56 rounded-lg" />
            <Skeleton className="h-4 w-40 rounded-lg" />
          </div>
        </div>
      )}
      <div className="mt-4 mb-4">
        <Skeleton className="h-10 w-full rounded-lg" />
      </div>
      <ResourceBodySkeleton />
    </div>
  );
}
