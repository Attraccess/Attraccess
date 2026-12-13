import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Resource } from '@attraccess/react-query-client';
import { Skeleton } from '@heroui/react';
import { ShapesIcon } from 'lucide-react';
import { useMediaQuery } from '../../../../hooks/useIsDesktop';
import { filenameToUrl } from '../../../../api';
import de from '../resourceDetails.de.json';
import en from '../resourceDetails.en.json';
import { ResourceBodySkeleton } from './ResourceBodySkeleton';
import { useMorphName } from '../../../../utils/page-transitions/useMorphName';

/** The app shell's mobile breakpoint, as in OverviewSectionsProvider. */
const PHONE_QUERY = '(max-width: 47.999rem)';

/**
 * The resource page while its own request is out: the header from the list the user came from when it is cached (else a
 * header skeleton), then tabs and an overview-shaped body as skeletons. No centred spinner.
 */
export function ResourceLoadingSkeleton({ resourceId, seed }: Readonly<{ resourceId: number; seed?: Resource }>) {
  const { t } = useTranslations({ en, de });
  const morph = useMorphName(resourceId);
  const isPhone = useMediaQuery(PHONE_QUERY, false);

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
          // Shaped like ResourceHeader's subtitle: status and facts on a phone, description and facts above.
          subtitle={
            <div className="flex flex-col gap-1.5">
              {isPhone ? (
                <Skeleton className="h-6 w-28 rounded-full" />
              ) : (
                seed.description && <span>{seed.description}</span>
              )}
              <Skeleton className="h-4 w-48 rounded-md" />
            </div>
          }
          backTo="/resources"
          noMargin
          // The same placeholder as ResourceHeader, so the title does not move and the morph has a thumbnail.
          icon={!seed.imageFilename && !isPhone && <ShapesIcon className="w-6 h-6" />}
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
