import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { CheckCircleIcon } from 'lucide-react';
import { ResourceHealthStateDto, useGetResourceHealth, useCanManageMaintenance } from '@attraccess/react-query-client';
import { Button, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { useMarkResourceHealthy } from './useMarkResourceHealthy';

interface Props {
  resourceId: number;
}

export function ResourceHealthWarning({ resourceId }: Props) {
  const { t } = useTranslations({ en, de });
  const formatDateTime = useDateTimeFormatter({ showDate: true, showTime: true });

  const { data: summary } = useGetResourceHealth({ path: { resourceId } }, undefined, {
    refetchInterval: 5000,
  });

  const { data: maintenancePermissions } = useCanManageMaintenance({ path: { resourceId } });
  const canManage = maintenancePermissions?.canManage === true;

  const { markHealthy, isPending } = useMarkResourceHealthy(resourceId);

  if (!summary || summary.isHealthy) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 mb-6">
      {summary.unhealthyEntries.map((entry: ResourceHealthStateDto) => {
        // `plugin:<name>:<key>` is how plugin entries are stored; only the plugin's name means something to a reader.
        const pluginName = entry.identifier?.match(/^plugin:(.+):[^:]*$/)?.[1];
        const identifierLabel = pluginName
          ? t('alert.identifier.plugin', { plugin: pluginName })
          : entry.identifier || t('alert.identifier.default');

        return (
          <Alert status="danger" key={entry.id}>
            <AlertContent>
              <AlertTitle>{t('alert.title')}</AlertTitle>
              <AlertDescription>{t('alert.description')}</AlertDescription>
              <div className="flex flex-col gap-1 mt-2 text-sm w-full">
                <div>
                  <span className="text-gray-500 mr-1">{t('alert.identifier.label')}:</span>
                  <span className="font-medium">{identifierLabel}</span>
                </div>
                <div>
                  <span className="text-gray-500 mr-1">{t('alert.reason.label')}:</span>
                  <span className="whitespace-pre-wrap">
                    {entry.reason && entry.reason.length > 0 ? entry.reason : t('alert.reason.noReason')}
                  </span>
                </div>
                <div>
                  <span className="text-gray-500 mr-1">{t('alert.lastSeen')}:</span>
                  <span>{formatDateTime(entry.lastReportedAt, '')}</span>
                </div>
              </div>
              {canManage && (
                <Button
                  className="mt-3 self-start"
                  variant="danger-soft"
                  onPress={() => markHealthy(entry.id)}
                  isPending={isPending}
                >
                  <CheckCircleIcon size={16} />
                  {t('actions.markHealthy')}
                </Button>
              )}
            </AlertContent>
          </Alert>
        );
      })}
    </div>
  );
}
