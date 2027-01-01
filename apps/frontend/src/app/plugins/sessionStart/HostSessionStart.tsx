import { Spinner } from '@heroui/react';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import type { PluginSessionStartProps } from '@attraccess/plugins-frontend-sdk';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { suggestedTopUp } from '../../resources/details/resourceBillingInfo/suggestedTopUp';
import { useResourceBilling } from '../../resources/details/resourceBillingInfo/useResourceBilling';
import { ResourceUsageSession } from '../../resources/usage/resourceUsageSession';
import { SessionCost } from './SessionCost';
import de from './de.json';
import en from './en.json';

/** The session start of the resource page, for `PluginSessionStart` of the plugin SDK. */
export function HostSessionStart({ resourceId, onSession }: Readonly<PluginSessionStartProps>) {
  const { t } = useTranslations({ en, de });
  const { data: resource, isError, refetch } = useGetOneResourceById({ path: { id: resourceId } });
  const billing = useResourceBilling(resourceId);
  if (!resource && isError) {
    return (
      <StatusAlert status="danger" title={t('notLoaded')}>
        <Button size="sm" variant="secondary" onPress={() => void refetch()}>
          {t('retry')}
        </Button>
      </StatusAlert>
    );
  }
  if (!resource) {
    return (
      <div className="flex justify-center py-4">
        <Spinner color="accent" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-cy="plugin-session-start">
      <SessionCost resourceId={resourceId} />
      <ResourceUsageSession
        headerless
        resourceId={resourceId}
        resource={resource}
        onOwnSession={onSession}
        insufficientBalanceDesiredAmount={suggestedTopUp(billing)}
      />
    </div>
  );
}
