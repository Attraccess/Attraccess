import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import type { ReactNode } from 'react';
import type { NodeDetailView } from '../devices/api';
import { DeviceUnavailable } from '../devices/DeviceUnavailable';
import { useNodeDetail } from '../devices/useNodeDetail';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';

/**
 * Reads the device live and gives it to `children`. While it cannot be read (not in the fabric, sidecar down) it says
 * why instead (the History tab still shows what happened to it). A stale answer is marked.
 */
export function NodeDetailGate({
  nodeId,
  dataCy,
  children,
}: Readonly<{
  nodeId: string;
  /** Marks the readable device's content (one tab only, so the mark stays unique on a page). */
  dataCy?: string;
  children: (node: NodeDetailView, refetch: () => Promise<unknown>) => ReactNode;
}>) {
  const { t } = useMatterTranslations();
  const { canRead } = useMatterPermissions();
  const detail = useNodeDetail(nodeId, canRead);
  const node = detail.data;
  if (!node) {
    if (detail.loading) return <Spinner data-cy="matter-device-loading" />;
    return (
      <div className="mt:flex mt:min-w-0 mt:flex-col mt:gap-4">
        <DeviceUnavailable failure={detail.failure} onRetry={detail.refetch} />
      </div>
    );
  }
  return (
    <div className="mt:flex mt:min-w-0 mt:flex-col mt:gap-4" data-cy={dataCy}>
      {detail.stale && (
        <StatusAlert status="warning" title={t('devices.stale.title')} data-cy="matter-device-stale">
          {t('devices.stale.text')}
        </StatusAlert>
      )}
      {children(node, detail.refetch)}
    </div>
  );
}
