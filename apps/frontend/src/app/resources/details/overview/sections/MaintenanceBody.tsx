import { DateTimeDisplay, useTranslations } from '@attraccess/plugins-frontend-ui';
import { MaintenanceReasonDisplay } from '../../../../../components/MaintenanceReasonDisplay';
import { RequestsSection } from '../../maintenance-hub/requests-section';
import { ScheduleProgressBar } from '../../maintenance-hub/ScheduleProgressBar';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { useMaintenanceOverview } from './useMaintenanceOverview';

export function MaintenanceBody({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { upcoming, schedules } = useMaintenanceOverview(resourceId);
  const next = upcoming[0];

  return (
    <div className="flex flex-col gap-4">
      <RequestsSection resourceId={resourceId} />
      <div className="flex flex-col gap-1 text-sm">
        <h3 className="font-medium">{t('maintenance.next')}</h3>
        {next ? (
          <p className="text-muted">
            <DateTimeDisplay date={next.startTime} />
            {next.reason && (
              <>
                {' · '}
                <MaintenanceReasonDisplay reason={next.reason} />
              </>
            )}
          </p>
        ) : (
          <p className="text-muted">{t('maintenance.noService')}</p>
        )}
      </div>
      {schedules.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">{t('maintenance.schedules')}</h3>
          {schedules.map(
            (schedule) =>
              schedule.progress && (
                <ScheduleProgressBar
                  key={schedule.id}
                  name={schedule.name ?? t('maintenance.scheduleUnnamed')}
                  progress={schedule.progress}
                />
              ),
          )}
        </div>
      )}
    </div>
  );
}
