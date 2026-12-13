import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../i18n';
import { FlowsUsingController } from './FlowsUsingController';

/**
 * What removing does. Only a claimed controller with managed SSH access is cleaned up; without that access the
 * removal stops, so the text must not promise a device cleanup.
 */
export function RemoveControllerMessage({
  controllerId,
  name,
  claimed,
  unmanaged,
}: {
  controllerId: number;
  name: string;
  claimed: boolean;
  unmanaged: boolean;
}) {
  const { t } = useWagoTranslations();
  const description = !claimed
    ? 'remove.unclaimedDescription'
    : unmanaged
      ? 'remove.unmanagedDescription'
      : 'remove.description';

  return (
    <>
      <p>{t('remove.question', { name })}</p>
      <StatusAlert status="warning">{t(description)}</StatusAlert>
      {claimed && <FlowsUsingController controllerId={controllerId} />}
    </>
  );
}
