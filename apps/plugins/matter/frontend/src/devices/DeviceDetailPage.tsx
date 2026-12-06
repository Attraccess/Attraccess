import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Button, Spinner } from '@heroui/react';
import { ArrowLeftIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';
import { matterTabPath } from '../matterPaths';
import { useMatterPermissions } from '../permissions';
import { AdministratorsSection } from './AdministratorsSection';
import { DeviceUnavailable } from './DeviceUnavailable';
import { DiagnosticsSection } from './DiagnosticsSection';
import { EndpointTree } from './EndpointTree';
import { HealthChip } from './HealthChip';
import { HealthSection } from './HealthSection';
import { HistorySection } from './HistorySection';
import { IdentityCard } from './IdentityCard';
import { LabelForm } from './LabelForm';
import { nodeName } from './nodeLabel';
import { RemoveFromFabric } from './RemoveFromFabric';
import { ShareSection } from './ShareSection';
import { TestControlsLock } from './TestControlsLock';
import { useEndpointStates } from './useEndpointStates';
import { useNodeDetail } from './useNodeDetail';

/**
 * `/matter/devices/:nodeId`: one device as a full page with a way back to the list: its name (written to the device),
 * identity, health, the endpoint tree, removal, sharing and a collapsed Diagnostics section. Everything is read live;
 * a device that is not in the fabric (any more), or cannot be read now, shows why and its history only.
 */
export function DeviceDetailPage({ nodeId }: Readonly<{ nodeId: string }>) {
  const { t } = useMatterTranslations();
  const navigate = useNavigate();
  const { canRead, canManage, canCommission, canCommandDirect } = useMatterPermissions();
  // Not stored: leaving the page locks the test controls again (the tab mounts one page per device).
  const [unlocked, setUnlocked] = useState(false);
  const detail = useNodeDetail(nodeId, canRead);
  const endpointStates = useEndpointStates();
  const node = detail.data;
  // A device that cannot be read (sidecar down or paused, device gone) shows no controls: they come back locked.
  if (!node && unlocked) setUnlocked(false);

  const back = (
    <div>
      <Button
        variant="tertiary"
        size="sm"
        onPress={() => navigate(matterTabPath('devices'))}
        data-cy="matter-back-to-devices"
      >
        <ArrowLeftIcon className="mt:h-4 mt:w-4" />
        {t('devices.back')}
      </Button>
    </div>
  );

  if (!node) {
    return (
      <div className="mt:flex mt:min-w-0 mt:flex-col mt:gap-4">
        {back}
        {detail.loading ? (
          <Spinner data-cy="matter-device-loading" />
        ) : (
          <>
            <DeviceUnavailable failure={detail.failure} onRetry={detail.refetch} />
            <HistorySection nodeId={nodeId} enabled={canRead} showSubject />
          </>
        )}
      </div>
    );
  }

  const name = nodeName(node, (id) => t('devices.nodeFallback', { nodeId: id }));
  const testControls = canCommandDirect ? { unlocked } : null;
  const hasCommands = node.endpoints.some((part) => part.profiles.some((profile) => profile.commands.length > 0));

  return (
    <div className="mt:flex mt:min-w-0 mt:flex-col mt:gap-4" data-cy="matter-device-detail">
      {back}
      <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
        <h2 className="mt:min-w-0 mt:break-words mt:text-xl mt:font-semibold" data-cy="matter-device-name">
          {name}
        </h2>
        <HealthChip state={node.health.state} />
      </div>
      {detail.stale && (
        <StatusAlert status="warning" title={t('devices.stale.title')} data-cy="matter-device-stale">
          {t('devices.stale.text')}
        </StatusAlert>
      )}
      {canManage && node.labelWritable && (
        // Not a Card: form fields share the Card's fill and would be invisible (ATT-294 / ATT-834).
        <section className="mt:rounded-xl mt:border mt:border-separator mt:p-4" data-cy="matter-device-label-section">
          <LabelForm
            nodeId={nodeId}
            endpointId={0}
            current={node.nodeLabel}
            title={t('devices.label.device')}
            help={t('help.field.name')}
            idPrefix="matter-node"
            onSaved={detail.refetch}
          />
        </section>
      )}
      {canCommission && (
        // The removed device leaves the list; the reload then shows that it is gone, with its history.
        <RemoveFromFabric nodeId={nodeId} name={name} onChanged={() => void detail.refetch()} />
      )}
      <HealthSection health={node.health} />
      <IdentityCard node={node} />
      {canCommission && <ShareSection nodeId={nodeId} name={name} />}
      <AdministratorsSection administrators={node.administrators} />
      <section className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-endpoints">
        <h3 className="mt:text-lg mt:font-semibold">{t('devices.endpoint.title')}</h3>
        <TermExplanation term="endpoint" className="mt:text-muted" />
        {testControls && hasCommands && <TestControlsLock unlocked={unlocked} onChange={setUnlocked} />}
        <EndpointTree
          endpoints={node.endpoints}
          nodeId={nodeId}
          bridgeName={name}
          canEdit={canManage}
          canRead={canRead}
          testControls={testControls}
          onRenamed={detail.refetch}
          onStateLoaded={endpointStates.report}
        />
      </section>
      <HistorySection nodeId={nodeId} enabled={canRead} />
      <DiagnosticsSection node={node} endpointStates={endpointStates.states} />
    </div>
  );
}
