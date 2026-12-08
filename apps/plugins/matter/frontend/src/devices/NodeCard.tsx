import { Button, Card } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { Fact } from '../Fact';
import { useMatterTranslations } from '../i18n';
import { matterDevicePath } from '../matterPaths';
import { AlarmChip } from './AlarmChip';
import type { AlarmOverviewRow, BatteryOverviewRow, NodeSummaryView } from './api';
import { BatteryChip } from './BatteryChip';
import { HealthChip } from './HealthChip';
import { nodeName, softwareLabel } from './nodeLabel';

/**
 * One device in the list; its details open its page. Nothing here sends a command. Its active alarms and its lowest
 * battery stand next to its health.
 */
export function NodeCard({
  node,
  battery = null,
  alarms = [],
}: Readonly<{ node: NodeSummaryView; battery?: BatteryOverviewRow | null; alarms?: readonly AlarmOverviewRow[] }>) {
  const { t } = useMatterTranslations();
  const navigate = useNavigate();
  const name = nodeName(node, (nodeId) => t('devices.nodeFallback', { nodeId }));
  const { identity } = node;
  const software = softwareLabel(identity);
  const vendorProduct = [identity.vendorName, identity.productName].filter(Boolean).join(' / ');
  return (
    <Card data-cy="matter-node" data-node-id={node.nodeId}>
      <Card.Content className="mt:flex mt:flex-col mt:gap-3">
        <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
          <h3 className="mt:min-w-0 mt:break-words mt:text-base mt:font-semibold" data-cy="matter-node-name">
            {name}
          </h3>
          <HealthChip state={node.health.state} />
          {alarms.length > 0 && <AlarmChip alarms={alarms} />}
          {battery && <BatteryChip battery={battery} />}
        </div>
        <dl className="mt:grid mt:grid-cols-1 mt:gap-3 mt:text-sm mt:sm:grid-cols-3">
          <Fact label={t('devices.vendorProduct')}>{vendorProduct || t('devices.unknown')}</Fact>
          <Fact label={t('devices.software')}>
            <span data-cy="matter-node-software">
              {software ?? t('devices.unknown')}
              {identity.hardwareVersion !== null && (
                <span className="mt:block mt:text-muted">
                  {t('devices.hardware', { version: identity.hardwareVersion })}
                </span>
              )}
            </span>
          </Fact>
          <Fact label={t('devices.endpoints')}>{node.endpointCount}</Fact>
        </dl>
        <div>
          <Button
            size="sm"
            variant="tertiary"
            onPress={() => navigate(matterDevicePath(node.nodeId))}
            aria-label={t('devices.detailsFor', { name })}
            data-cy="matter-node-open"
          >
            {t('devices.details')}
          </Button>
        </div>
      </Card.Content>
    </Card>
  );
}
