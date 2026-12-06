import { Button, Card } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { Fact } from '../Fact';
import { useMatterTranslations } from '../i18n';
import { matterDevicePath } from '../matterPaths';
import type { NodeSummaryView } from './api';
import { HealthChip } from './HealthChip';
import { nodeName, softwareLabel } from './nodeLabel';

/** One device in the list; its details open its page. Nothing here sends a command. */
export function NodeCard({ node }: Readonly<{ node: NodeSummaryView }>) {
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
