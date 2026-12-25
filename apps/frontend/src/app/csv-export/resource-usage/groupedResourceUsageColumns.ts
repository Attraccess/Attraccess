import { formatUserDisplayName } from '@attraccess/shared';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { FieldDefinition, metadataFields } from '../export-config/csv';
import type { GroupedResourceUsageRow } from './groupResourceUsage';
import { combinedOperatingDurationStatus } from './operating-duration';
import type { OperatingDurationSummary } from './operating-duration';

interface GroupedResourceUsageColumnsInput {
  t: TFunction;
  formatUsageDuration: (value: number) => string;
  operatingDurations: Record<number, OperatingDurationSummary> | undefined;
  items: GroupedResourceUsageRow[];
}

/**
 * The fields offered when the resource usage export is grouped by user and resource. Shared fields keep
 * the per-session keys (templates reference them); per-session-only fields are left out, so a configured
 * column using one shows as unavailable.
 */
export function buildGroupedResourceUsageColumns({
  t,
  formatUsageDuration,
  operatingDurations,
  items,
}: GroupedResourceUsageColumnsInput): FieldDefinition<GroupedResourceUsageRow>[] {
  // translated once per rebuild, not once per row (each t() call compiles its template)
  const statusLabels = { provisional: t('status.provisional'), unavailable: t('status.unavailable') };
  return [
    { label: t('columns.resourceId'), key: 'resourceId', getter: (item) => item.resource?.id, selectedByDefault: true },
    {
      label: t('columns.resourceName'),
      key: 'resourceName',
      getter: (item) => item.resource?.name,
      selectedByDefault: true,
    },
    {
      label: t('columns.userId'),
      key: 'userId',
      getter: (item) => item.user?.id ?? item.userId,
      selectedByDefault: true,
    },
    { label: t('columns.username'), key: 'username', getter: (item) => item.user?.username, selectedByDefault: true },
    {
      label: t('columns.userDisplayName'),
      key: 'userDisplayName',
      getter: (item) => (item.user ? formatUserDisplayName(item.user) : ''),
    },
    {
      label: t('columns.sessionCount'),
      key: 'sessionCount',
      getter: (item) => item.sessionCount,
      selectedByDefault: true,
    },
    { label: t('columns.firstStartTimeISO'), key: 'firstStartTimeISO', getter: (item) => item.firstStartTime },
    { label: t('columns.lastEndTimeISO'), key: 'lastEndTimeISO', getter: (item) => item.lastEndTime ?? '' },
    {
      label: t('columns.usageInMinutes'),
      key: 'usageInMinutes',
      getter: (item) => formatUsageDuration(item.usageInMinutes),
    },
    {
      label: t('columns.usageInHours'),
      key: 'usageInHours',
      getter: (item) => formatUsageDuration(item.usageInMinutes / 60),
      selectedByDefault: true,
    },
    // summed per group, hence the "Total …" labels; the keys stay the per-session ones templates use
    {
      label: t('columns.totalSessionDurationMs'),
      key: 'sessionDurationMs',
      getter: (item) => item.sessionDurationMs,
      selectedByDefault: true,
    },
    {
      label: t('columns.totalOperatingDurationMs'),
      key: 'operatingDurationMs',
      getter: (item) => item.operatingDurationMs,
      selectedByDefault: true,
    },
    {
      label: t('columns.durationStatus'),
      key: 'durationStatus',
      getter: (item) => combinedOperatingDurationStatus(operatingDurations?.[item.resourceId], statusLabels),
      selectedByDefault: true,
    },
    { label: t('columns.userEmail'), key: 'userEmail', getter: (item) => item.userEmail ?? '' },
    {
      label: t('columns.userExternalIdentifier'),
      key: 'userExternalIdentifier',
      getter: (item) => item.user?.externalIdentifier ?? '',
    },
    ...metadataFields(
      items,
      (item) => item.resource?.metadata,
      (key) => t('metadataField', { key }),
    ),
  ];
}
