import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import type { MatterPermissions } from '../permissions';
import { useFabricSetup } from './FabricSetupContext';
import { RecoveryAction } from './RecoveryAction';
import { SetupMatterAction } from './SetupMatterAction';

/**
 * The page-level fabric guidance below the degraded banner (ATT-1464): while the sidecar is connected but has no
 * fabric, or the fabric needs recovery. Hidden while the readiness is unknown or the connection is down (the degraded
 * banner speaks first), and on Infrastructure, where the fabric card itself offers the same actions.
 */
export function MatterFabricSetupBanner({
  permissions,
  onInfrastructure,
}: Readonly<{ permissions: MatterPermissions; onInfrastructure: boolean }>) {
  const { t } = useMatterTranslations();
  const { readiness } = useFabricSetup();
  if (onInfrastructure || !(permissions.canRead || permissions.canCommission)) return null;
  if (readiness === 'no_fabric') {
    return (
      <StatusAlert status="warning" title={t('fabricSetup.banner.title')} data-cy="matter-fabric-setup-banner">
        <span className="mt:mb-2 mt:block">{t('fabricSetup.banner.text')}</span>
        <SetupMatterAction dataCy="matter-fabric-setup-banner" />
      </StatusAlert>
    );
  }
  if (readiness === 'recovery_required') {
    return (
      <StatusAlert status="danger" title={t('fabricSetup.recovery.title')} data-cy="matter-fabric-recovery-banner">
        <span className="mt:block">{t('fabricSetup.recovery.text')}</span>
        <RecoveryAction dataCy="matter-fabric-recovery-banner" />
      </StatusAlert>
    );
  }
  return null;
}
