import { Card } from '@heroui/react';
import { Fact } from '../Fact';
import { useMatterTranslations } from '../i18n';
import type { NodeDetailView } from './api';
import { softwareLabel } from './nodeLabel';

/** What the device reports about itself: vendor, product, serial, versions and attestation. Read-only. */
export function IdentityCard({ node }: Readonly<{ node: NodeDetailView }>) {
  const { t, tExists } = useMatterTranslations();
  const { identity } = node;
  const unknown = t('devices.unknown');
  const attestation = identity.attestation.status;
  return (
    <Card data-cy="matter-identity">
      <Card.Header>
        <Card.Title>{t('devices.identity.title')}</Card.Title>
      </Card.Header>
      <Card.Content>
        <dl className="mt:grid mt:grid-cols-1 mt:gap-3 mt:text-sm mt:sm:grid-cols-2">
          <Fact label={t('devices.identity.vendor')}>{identity.vendorName ?? unknown}</Fact>
          <Fact label={t('devices.identity.product')}>{identity.productName ?? unknown}</Fact>
          <Fact label={t('devices.identity.serial')}>{identity.serialNumber ?? unknown}</Fact>
          <Fact label={t('devices.identity.software')}>{softwareLabel(identity) ?? unknown}</Fact>
          <Fact label={t('devices.identity.hardware')}>{identity.hardwareVersion ?? unknown}</Fact>
          <Fact label={t('devices.identity.attestation')}>
            {tExists(`devices.attestation.${attestation}`) ? t(`devices.attestation.${attestation}`) : attestation}
            {node.attestationOverridden && (
              <span className="mt:block mt:text-warning" data-cy="matter-attestation-overridden">
                {t('devices.attestation.overriddenNote')}
              </span>
            )}
          </Fact>
          <Fact label={t('devices.nodeId')}>{node.nodeId}</Fact>
        </dl>
      </Card.Content>
    </Card>
  );
}
