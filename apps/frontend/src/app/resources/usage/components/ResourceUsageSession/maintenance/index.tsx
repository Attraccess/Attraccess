import { useCanManageMaintenance, useFindMaintenances } from '@attraccess/react-query-client';
import { DateTimeDisplay, useTranslations } from '@attraccess/plugins-frontend-ui';
import { MaintenanceReasonDisplay } from '../../../../../../components/MaintenanceReasonDisplay';
import { ResourceIntroducersList } from '../../../../../../components/ResourceIntroducersList';
import { StartSessionControls } from '../../StartSessionControls';
import { MarkDoneModal } from '../../../../details/maintenance-management/mark-done';
import { Alert, AlertContent, AlertDescription, AlertTitle, Button, Chip } from '@heroui/react';
import { CheckCircleIcon } from 'lucide-react';
import { useNow } from '../../../../../../hooks/useNow';
import { isMaintenanceActive, isMaintenanceOverdue } from '../../../../../../utils/maintenanceState';

import de from './de.json';
import en from './en.json';

interface Props {
  resourceId: number;
  /** The time ResourceUsageSession decided by, so this lists exactly the maintenances that made it show. */
  now: Date;
}

export function MaintenanceInProgressDisplay(props: Props) {
  const { resourceId, now } = props;

  const { t } = useTranslations({ en, de });

  // The same read as ResourceUsageSession (shared cache), polled so a finish elsewhere shows here.
  const { data: maintenances } = useFindMaintenances(
    { path: { resourceId }, query: { includeActive: true, includeUpcoming: true, includePast: false } },
    undefined,
    {
      refetchInterval: 5000,
    },
  );

  const { data: permissions } = useCanManageMaintenance({ path: { resourceId } });

  const activeMaintenances = (maintenances?.data ?? []).filter((maintenance) => isMaintenanceActive(maintenance, now));
  // Overdue needs a running clock; minute precision is plenty for it.
  const clock = useNow(60_000);

  return (
    <div className="flex flex-col gap-4">
      {activeMaintenances.map((maintenance) => (
        <Alert status="warning" key={maintenance.id}>
          <AlertContent>
            <AlertTitle>{t('alert.title')}</AlertTitle>
            {/* The end is only an estimate: the maintenance lasts until someone finishes it. */}
            <AlertDescription className="flex flex-wrap gap-x-3 gap-y-1">
              <span>
                {t('alert.since')}: <DateTimeDisplay date={maintenance.startTime} />
              </span>
              {maintenance.endTime && (
                <span className="inline-flex flex-wrap items-center gap-1">
                  <span>
                    {t('alert.expectedEnd')}: <DateTimeDisplay date={maintenance.endTime} />
                  </span>
                  {isMaintenanceOverdue(maintenance, clock) && (
                    <Chip size="sm" variant="soft" color="warning">
                      {t('alert.overdue')}
                    </Chip>
                  )}
                </span>
              )}
            </AlertDescription>
            <div className="mt-4 flex flex-col">
              <small className="text-sm text-gray-500">{t('alert.reason.label')}</small>
              <p className="text-lg whitespace-pre-wrap">
                <MaintenanceReasonDisplay reason={maintenance.reason} fallback={t('alert.reason.noReason')} />
              </p>
            </div>
            {permissions?.canManage && (
              <div className="mt-4">
                <MarkDoneModal resourceId={resourceId} maintenanceId={maintenance.id}>
                  {(open) => (
                    <Button variant="primary" onPress={open} className="w-full sm:w-auto">
                      <CheckCircleIcon className="w-4 h-4" />
                      {t('alert.markDone')}
                    </Button>
                  )}
                </MarkDoneModal>
              </div>
            )}
          </AlertContent>
        </Alert>
      ))}

      <ResourceIntroducersList resourceId={resourceId} title={t('maintainers')} />

      {permissions?.canManage && <StartSessionControls resourceId={resourceId} />}
    </div>
  );
}
