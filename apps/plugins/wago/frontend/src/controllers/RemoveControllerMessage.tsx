import { FlowsUsingDevice, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../i18n';

/** What removing does. Only a claimed controller is cleaned up. */
export function RemoveControllerMessage({
  controllerId,
  name,
  claimed,
}: {
  controllerId: number;
  name: string;
  claimed: boolean;
}) {
  const { t } = useWagoTranslations();
  const description = claimed ? 'remove.description' : 'remove.unclaimedDescription';

  return (
    <>
      <p>{t('remove.question', { name })}</p>
      <StatusAlert status="warning">{t(description)}</StatusAlert>
      {claimed && <FlowsUsingDevice provider="wago" deviceId={String(controllerId)} />}
    </>
  );
}
