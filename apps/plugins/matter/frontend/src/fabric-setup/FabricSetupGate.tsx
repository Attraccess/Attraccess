import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Card, Spinner } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import { CommissioningStepsCard } from '../tabs/CommissioningStepsCard';
import { useFabricSetup } from './FabricSetupContext';
import { RecoveryAction } from './RecoveryAction';
import { SetupMatterAction } from './SetupMatterAction';

/**
 * What the Commissioning tab shows instead of the flow while the fabric is not ready: a spinner while it is checked,
 * the connection notice, the recovery notice, or why setup comes first. Never a setup-code input.
 */
export function FabricSetupGate() {
  const { t } = useMatterTranslations();
  const { readiness, loadFailed } = useFabricSetup();
  if (readiness === 'unknown' && !loadFailed) {
    return <Spinner aria-label={t('fabricSetup.gate.loading')} data-cy="matter-commissioning-readiness-loading" />;
  }
  if (readiness === 'recovery_required') {
    return (
      <StatusAlert status="danger" title={t('fabricSetup.recovery.title')} data-cy="matter-commissioning-recovery">
        <span className="mt:block">{t('fabricSetup.gate.recoveryText')}</span>
        <RecoveryAction dataCy="matter-commissioning-recovery" />
      </StatusAlert>
    );
  }
  if (readiness === 'no_fabric') {
    return (
      <>
        <Card data-cy="matter-commissioning-no-fabric">
          <Card.Header>
            <Card.Title>{t('fabricSetup.banner.title')}</Card.Title>
          </Card.Header>
          <Card.Content className="mt:flex mt:flex-col mt:items-start mt:gap-3">
            <p>{t('fabricSetup.gate.noFabricText')}</p>
            <SetupMatterAction dataCy="matter-commissioning-setup" />
          </Card.Content>
        </Card>
        <CommissioningStepsCard />
      </>
    );
  }
  // Not connected, unreachable, or the check itself failed: the degraded banner above explains the connection.
  const key = readiness === 'not_connected' ? 'notConnectedText' : 'unreachableText';
  return (
    <StatusAlert status="default" title={t('fabricSetup.gate.notReadyTitle')} data-cy="matter-commissioning-not-ready">
      {t(`fabricSetup.gate.${key}`)}
    </StatusAlert>
  );
}
