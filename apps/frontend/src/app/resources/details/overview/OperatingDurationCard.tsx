import { Spinner } from '@heroui/react';
import { Activity } from 'lucide-react';
import { FlatSection } from '../../../../components/flatSection';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './operatingDurationCard.de.json';
import en from './operatingDurationCard.en.json';
import { useCanViewOperatingDuration, useOperatingDuration } from '../../operatingDuration';
import { OperatingTrackingNotice, useOperatingTrackingReadinessFromSummary } from '../operating-readiness';
import { formatDurationMs } from '@attraccess/shared';

interface OperatingDurationCardProps {
  resourceId: number;
  className?: string;
  headerless?: boolean;
}

function formatDuration(durationMs: number | null, unavailable: string): string {
  return durationMs === null ? unavailable : formatDurationMs(durationMs);
}

export function OperatingDurationCard({ resourceId, className, headerless }: OperatingDurationCardProps) {
  const { t } = useTranslations({ de, en });
  const canView = useCanViewOperatingDuration(resourceId);
  const { data, isLoading } = useOperatingDuration(resourceId, canView);

  const trackingReadiness = useOperatingTrackingReadinessFromSummary(
    resourceId,
    canView && data?.operatingDataAvailable === false,
    data?.operatingDataAvailable,
  );

  if (!canView) return null;

  return (
    <FlatSection
      className={className}
      headerless={headerless}
      icon={<Activity className="size-4" />}
      title={t('title')}
    >
      {isLoading ? (
        <div className="flex justify-center py-4">
          <Spinner size="sm" />
        </div>
      ) : !data ? null : (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          {data.operatingDataAvailable && (
            <div className="col-span-2 text-sm font-medium text-foreground-600">
              {data.isOperating ? t('running') : t('idle')}
            </div>
          )}
          <div>
            <dt className="text-foreground-500">{t('session')}</dt>
            <dd className="font-medium">{formatDuration(data.sessionDurationMs, t('unavailable'))}</dd>
          </div>
          <div>
            <dt className="text-foreground-500">{t('person')}</dt>
            <dd className="font-medium">{formatDuration(data.personDurationMs, t('unavailable'))}</dd>
          </div>
          {/* Tracking is optional: nothing about it when nobody set it up. */}
          {(data.operatingDataAvailable || trackingReadiness === 'waiting') && (
            <>
              <div>
                <dt className="text-foreground-500">{t('operating')}</dt>
                <dd className="font-medium">{formatDuration(data.operatingDurationMs, t('unavailable'))}</dd>
              </div>
              <div>
                <dt className="text-foreground-500">{t('unattributedOperating')}</dt>
                <dd className="font-medium">
                  {formatDuration(data.unattributedOperatingDurationMs, t('unavailable'))}
                </dd>
              </div>
            </>
          )}
          {data.isProvisional && <div className="col-span-2 text-warning">{t('provisional')}</div>}
          {trackingReadiness === 'waiting' && (
            <div className="col-span-2">
              <OperatingTrackingNotice resourceId={resourceId} readiness={trackingReadiness} />
            </div>
          )}
        </dl>
      )}
    </FlatSection>
  );
}
