import { ResourceUsage, useGetRunningPartBilling } from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';

/**
 * How the running record of a split session will be billed (fee per use, where the minutes are rounded from, what the
 * earlier parts charged), which only the server knows. It tells the session's owner, billing managers and resource
 * managers and answers everybody else with 404, so they are neither asked about nor offered an estimate.
 */
export function useRunningPartBilling(usage: ResourceUsage | null) {
  const { user, hasPermission } = useAuth();
  // After a project switch the running record is only the latest part of the session.
  const continuation = usage?.projectSwitchCharging != null;
  const mayView =
    !!usage &&
    (usage.userId === user?.id ||
      hasPermission('billing.manage') ||
      hasPermission('resources.update') ||
      hasPermission('resources.access.manage'));
  const { data, isError } = useGetRunningPartBilling({ path: { usageId: usage?.id ?? 0 } }, undefined, {
    enabled: continuation && mayView,
  });
  return { continuation, canEstimate: !continuation || mayView, data, isError };
}
