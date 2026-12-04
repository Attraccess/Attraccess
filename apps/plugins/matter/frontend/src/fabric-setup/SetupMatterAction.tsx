import { Button } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';
import { useFabricSetup } from './FabricSetupContext';

/**
 * While there is no fabric: "Set up Matter" (opens the setup dialog in place) for users with `matter.devices.manage`,
 * else who has to do it, named by permission (no user lookup).
 */
export function SetupMatterAction({ dataCy }: Readonly<{ dataCy: string }>) {
  const { t } = useMatterTranslations();
  const { canManage } = useMatterPermissions();
  const { openSetup } = useFabricSetup();
  if (!canManage) {
    return (
      <span className="mt:block" data-cy={`${dataCy}-ask-admin`}>
        {t('fabricSetup.askAdmin')}
      </span>
    );
  }
  return (
    <span className="mt:mt-2 mt:flex mt:flex-wrap mt:gap-2">
      <Button size="sm" onPress={openSetup} data-cy={`${dataCy}-open`}>
        {t('fabricSetup.open')}
      </Button>
    </span>
  );
}
