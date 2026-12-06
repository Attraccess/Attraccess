import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Card, Chip } from '@heroui/react';
import { Fact } from '../Fact';
import { SetupMatterAction } from '../fabric-setup/SetupMatterAction';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';
import type { FabricStatus } from './api';
import { Fingerprint } from './Fingerprint';
import { STORAGE_LEVEL } from './storageState';

const COLOR = { ok: 'success', warning: 'warning', danger: 'danger' } as const;

/** The fabric as the sidecar has it now, and the storage it runs on. Without a fabric, the way to set one up. */
export function FabricStatusCard({ status }: Readonly<{ status: FabricStatus }>) {
  const { t } = useMatterTranslations();
  const { fabric, storage } = status;
  const state = status.connected ? fabric.state : 'unknown';
  return (
    <Card data-cy="matter-fabric-status">
      <Card.Header>
        <Card.Title>{t('fabric.statusTitle')}</Card.Title>
      </Card.Header>
      <Card.Content className="mt:flex mt:flex-col mt:gap-3">
        <TermExplanation term="fabric" className="mt:text-muted" />
        <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
          <Chip variant="soft" color={state === 'initialized' ? 'success' : 'default'} data-cy="matter-fabric-state">
            {t(`fabric.state.${state}`)}
          </Chip>
          <Chip variant="soft" color={COLOR[STORAGE_LEVEL[storage]]} data-cy="matter-storage-state">
            {t(`fabric.storage.${storage}.label`)}
          </Chip>
        </div>
        <p className="mt:text-sm" data-cy="matter-storage-text">
          {t(`fabric.storage.${storage}.text`)}
        </p>
        {!status.connected && (
          <p className="mt:text-sm mt:text-muted" data-cy="matter-fabric-unreachable">
            {t('fabric.unreachableText')}
          </p>
        )}
        {state === 'uninitialized' && (
          <StatusAlert status="warning" title={t('fabricSetup.banner.title')} data-cy="matter-fabric-empty">
            <span className="mt:block">{t('fabricSetup.banner.text')}</span>
            <SetupMatterAction dataCy="matter-fabric-setup-card" />
          </StatusAlert>
        )}
        {fabric.fabricId !== null && (
          <dl className="mt:grid mt:grid-cols-1 mt:gap-3 mt:text-sm mt:sm:grid-cols-2">
            <Fact label={t('fabric.fabricId')} dataCy="matter-fabric-id">
              {fabric.fabricId}
            </Fact>
            {fabric.rootCertFingerprint !== null && (
              <Fact label={t('fabric.fingerprint')}>
                <Fingerprint value={fabric.rootCertFingerprint} />
              </Fact>
            )}
          </dl>
        )}
      </Card.Content>
    </Card>
  );
}
