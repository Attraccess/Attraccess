import { Button } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import type { FabricBackupStatus } from '../fabric-backup/api';
import { restoreBlocker } from '../fabric-backup/blockers';
import { useMatterTranslations } from '../i18n';

type Props = Readonly<{ status: FabricBackupStatus; onNew: () => void; onRestore: () => void }>;

/**
 * The two ways to a fabric: a new one, or the one in a backup. Each is enabled only when the backend's status allows
 * it (`actions.canCreateFabric`, `actions.canRestore`); a disabled option says why.
 */
export function FabricSetupChoice({ status, onNew, onRestore }: Props) {
  const { t } = useMatterTranslations();
  const blocker = restoreBlocker(status);
  const canNew = status.actions.canCreateFabric;
  return (
    <div className="mt:grid mt:grid-cols-1 mt:gap-3 mt:sm:grid-cols-2">
      <Card data-cy="matter-fabric-setup-option-new">
        <Card.Content className="mt:flex mt:flex-col mt:gap-2">
          <p className="mt:text-sm">{t('fabricSetup.dialog.newText')}</p>
          {!canNew && <p className="mt:text-sm mt:text-muted">{t('fabricSetup.dialog.newBlocked')}</p>}
          <Button isDisabled={!canNew} onPress={onNew} data-cy="matter-fabric-setup-new">
            {t('fabricSetup.dialog.new')}
          </Button>
        </Card.Content>
      </Card>
      <Card data-cy="matter-fabric-setup-option-restore">
        <Card.Content className="mt:flex mt:flex-col mt:gap-2">
          <p className="mt:text-sm">{t('fabricSetup.dialog.restoreText')}</p>
          {blocker && <p className="mt:text-sm mt:text-muted">{t(`fabric.blocked.${blocker}`)}</p>}
          <Button
            variant="secondary"
            isDisabled={blocker !== null}
            onPress={onRestore}
            data-cy="matter-fabric-setup-restore"
          >
            {t('fabricSetup.dialog.restore')}
          </Button>
        </Card.Content>
      </Card>
    </div>
  );
}
