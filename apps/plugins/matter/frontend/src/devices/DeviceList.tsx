import { EmptyState, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { compareCharge } from '../../../shared/profiles';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';
import { useMatterErrorText } from '../useMatterErrorText';
import { NodeCard } from './NodeCard';
import { RetryButton } from './RetryButton';
import { nodeName } from './nodeLabel';
import { useDeviceOverview } from './useDeviceOverview';
import { useNodes } from './useNodes';

/**
 * The Devices tab's list: exactly the devices in the fabric now, sorted by name. While the sidecar cannot be asked it
 * says why and shows no devices. Loading, empty and error states are its own: a failing list never touches the rest of
 * the page.
 */
export function DeviceList() {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const { canRead } = useMatterPermissions();
  const nodes = useNodes(canRead);
  // The chips are extra: a list whose overview cannot be read shows its devices without them.
  const overview = useDeviceOverview(canRead).data;

  const fallback = (nodeId: string) => t('devices.nodeFallback', { nodeId });
  const shown = [...(nodes.data?.nodes ?? [])].sort((a, b) =>
    nodeName(a, fallback).localeCompare(nodeName(b, fallback)),
  );

  return (
    <div className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-device-list">
      {nodes.stale && (
        <StatusAlert status="warning" title={t('devices.stale.title')} data-cy="matter-devices-stale">
          {t('devices.stale.text')}
        </StatusAlert>
      )}
      {nodes.loading && <Spinner data-cy="matter-devices-loading" />}
      {!nodes.loading && nodes.error && (
        <StatusAlert status="danger" title={t('devices.loadError')} data-cy="matter-devices-error">
          <span className="mt:block">{errorText(nodes.failure, (code) => `devices.liveError.${code}`)}</span>
          <RetryButton onRetry={nodes.refetch} data-cy="matter-devices-retry" />
        </StatusAlert>
      )}
      {!nodes.loading && !nodes.error && nodes.data && shown.length === 0 && (
        <div data-cy="matter-devices-empty">
          <EmptyState message={t('devices.noDevices')} />
        </div>
      )}
      <ul className="mt:flex mt:flex-col mt:gap-3">
        {shown.map((node) => (
          <li key={node.nodeId}>
            <NodeCard
              node={node}
              // The node's worst battery: the lowest, by its charge level when it reports no percentage.
              battery={
                overview?.batteries.filter((battery) => battery.nodeId === node.nodeId).sort(compareCharge)[0] ?? null
              }
              alarms={overview?.alarms.filter((alarm) => alarm.nodeId === node.nodeId)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
