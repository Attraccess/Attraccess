import { Button } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { useMatterTranslations } from '../i18n';
import { matterTabPath } from '../matterPaths';
import { useMatterPermissions } from '../permissions';

/**
 * While the fabric needs recovery: the way to the recovery panel on Infrastructure (`matter.devices.read`), and for
 * users without `matter.devices.manage` who has to settle it. Never a "Set up new". The recovery panel itself needs
 * manage, so readers without it get "Open Infrastructure" (they see the fabric card there, not the panel).
 */
export function RecoveryAction({ dataCy }: Readonly<{ dataCy: string }>) {
  const { t } = useMatterTranslations();
  const navigate = useNavigate();
  const { canRead, canManage } = useMatterPermissions();
  return (
    <>
      {!canManage && (
        <span className="mt:block" data-cy={`${dataCy}-ask-admin`}>
          {t('fabricSetup.askAdminRecovery')}
        </span>
      )}
      {canRead && (
        <span className="mt:mt-2 mt:flex mt:flex-wrap mt:gap-2">
          <Button
            size="sm"
            variant="secondary"
            onPress={() => navigate(matterTabPath('infrastructure'))}
            data-cy={`${dataCy}-open`}
          >
            {t(canManage ? 'fabricSetup.openRecovery' : 'banner.openInfrastructure')}
          </Button>
        </span>
      )}
    </>
  );
}
