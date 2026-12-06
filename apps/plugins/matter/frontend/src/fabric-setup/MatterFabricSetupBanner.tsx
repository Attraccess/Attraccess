import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';
import type { MatterPermissions } from '../permissions';
import { useFabricSetup } from './FabricSetupContext';
import { SetupMatterAction } from './SetupMatterAction';

/**
 * The page-level fabric guidance below the degraded banner (ATT-1464): while the sidecar is connected but has no
 * fabric. Hidden while the readiness is unknown or the connection is down (the degraded
 * banner speaks first), and (`hidden`) on Infrastructure, where the fabric card offers the same action, and on
 * Commissioning, whose fabric gate says the same in place of the flow.
 */
export function MatterFabricSetupBanner({
  permissions,
  hidden,
}: Readonly<{ permissions: MatterPermissions; hidden: boolean }>) {
  const { t } = useMatterTranslations();
  const { readiness } = useFabricSetup();
  if (hidden || !(permissions.canRead || permissions.canCommission)) return null;
  if (readiness === 'no_fabric') {
    return (
      <StatusAlert status="warning" title={t('fabricSetup.banner.title')} data-cy="matter-fabric-setup-banner">
        <span className="mt:block">{t('fabricSetup.banner.text')}</span>
        <TermExplanation term="fabric" />
        <SetupMatterAction dataCy="matter-fabric-setup-banner" />
      </StatusAlert>
    );
  }
  return null;
}
