import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { WagoController } from '../api/client';
import type { ControllerManagement } from '../../../shared/management';
import { isManagementBusy } from '../api/queries';
import { ControllerDropCountsRow, ControllerDropCountsWarning } from '../diagnostics/DropCounts';
import { useWagoTranslations } from '../i18n';
import { ConnectionFact } from './ConnectionFact';
import { ConnectionFailureAlert } from './ConnectionFailureAlert';
import { ControllerModelFact } from './ControllerModelFact';
import { ControllerStatus } from './ControllerStatus';
import { LeftoverLoginList } from './LeftoverLoginList';
import { SoftwareFact } from './SoftwareFact';
import { SoftwareFailureAlert } from './SoftwareFailureAlert';

interface ControllerDetailsProps {
  controller: WagoController;
  /** Absent until loaded, and for controllers that are not registered. */
  management?: ControllerManagement;
  setupUnfinished: boolean;
  onChangeConnection: () => void;
  /** Absent while a setup of this controller is unfinished. */
  onSetUpAgain?: () => void;
}

/** What is known about a controller: status, model, software and connection, and what needs attention. */
export function ControllerDetails(props: ControllerDetailsProps) {
  const { controller, management, setupUnfinished, onChangeConnection, onSetUpAgain } = props;
  const { t, tBackendMessage } = useWagoTranslations();
  const claimed = controller.trustState === 'claimed';
  const ready = management?.access === 'ready';
  const busy = isManagementBusy(management);
  const leftovers = management?.connection.leftoverLogins ?? [];
  return (
    <div className="wg:space-y-4">
      <dl className="wg:space-y-2">
        <div>
          <dt className="wg:text-sm wg:text-muted">{t('controllers.status')}</dt>
          <dd>
            <ControllerStatus controller={controller} setupUnfinished={setupUnfinished} />
          </dd>
        </div>
        <ControllerModelFact controller={controller} firmware={management?.firmware} />
        {management && <SoftwareFact software={management.software} />}
        {management && <ConnectionFact management={management} />}
        {claimed && <ControllerDropCountsRow controllerId={controller.id} />}
      </dl>
      {controller.compatibilityError && (
        <StatusAlert status="warning">{tBackendMessage(controller.compatibilityError)}</StatusAlert>
      )}
      {claimed && <ControllerDropCountsWarning controllerId={controller.id} />}
      {management?.access === 'setup-required' && !setupUnfinished && (
        <StatusAlert status="warning" title={t('management.setupRequired.title')}>
          {t('management.setupRequired.description')}
        </StatusAlert>
      )}
      {ready && management.software.state === 'failed' && management.software.failure && (
        <SoftwareFailureAlert
          controllerId={controller.id}
          software={management.software}
          failure={management.software.failure}
          isDisabled={busy}
          onSetUpAgain={onSetUpAgain}
        />
      )}
      {ready && (
        <ConnectionFailureAlert management={management} isDisabled={busy} onChangeConnection={onChangeConnection} />
      )}
      {leftovers.length > 0 && (
        <StatusAlert status="warning" title={t('management.leftover.title')}>
          <LeftoverLoginList logins={leftovers} />
        </StatusAlert>
      )}
    </div>
  );
}
