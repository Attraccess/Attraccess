import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { useSyncExternalStore } from 'react';
import { useWagoTranslations } from '../i18n';
import { describeResourceSection, withUnknownConnections } from './describeResourceSection';
import type { ResourceDiagnosticsAccess } from './ResourceDiagnostics';
import { usesWago } from './resourceDiagnosticsModel';
import { useResourceDiagnosticsQuery } from './useResourceDiagnosticsQuery';

/** What the `resource.overview` section reports while its body is closed. */
export function useResourceDiagnosticsSection(
  resourceId: number,
  access: ResourceDiagnosticsAccess,
): ResourceSectionState {
  const allowed = useSyncExternalStore(access.subscribe, access.getSnapshot);
  const query = useResourceDiagnosticsQuery(resourceId, allowed);
  const { t } = useWagoTranslations();
  const formatDateTime = useDateTimeFormatter();

  if (!allowed) return { isEmpty: true };
  // A failed lookup is not worth cluttering the resource page; the WAGO page shows details.
  if (!query.data) return query.errorUpdatedAt === 0 ? { isLoading: true } : { isEmpty: true };
  if (!usesWago(query.data)) return { isEmpty: true };
  const data = query.isError ? withUnknownConnections(query.data) : query.data;
  return describeResourceSection(resourceId, data, { t, formatDateTime: (value) => String(formatDateTime(value)) });
}
