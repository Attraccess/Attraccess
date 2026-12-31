import { Spinner } from '@heroui/react';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import type { PluginSessionStartProps } from '@attraccess/plugins-frontend-sdk';
import { exampleCost } from '../../resources/details/resourceBillingInfo/exampleCost';
import { useResourceBilling } from '../../resources/details/resourceBillingInfo/useResourceBilling';
import { ResourceUsageSession } from '../../resources/usage/resourceUsageSession';
import { SessionCost } from './SessionCost';

/** The session start of the resource page, for `PluginSessionStart` of the plugin SDK. */
export function HostSessionStart({ resourceId, onSession }: Readonly<PluginSessionStartProps>) {
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const billing = useResourceBilling(resourceId);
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
        // The same suggested top-up as on the page of the resource.
        insufficientBalanceDesiredAmount={Math.ceil(exampleCost(billing, 10, 10, 100) ?? 0) || 10}
      />
    </div>
  );
}
