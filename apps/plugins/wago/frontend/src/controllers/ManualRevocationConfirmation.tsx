import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Checkbox } from '@heroui/react';
import { useEffect } from 'react';
import { useControllerRemovalQuery, useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

/**
 * Shown in the Remove and Force delete dialogs when the controller's MQTT credentials must be revoked on the broker
 * by hand. The dialog owns `checked`; it starts unticked every time the dialog opens.
 */
export function ManualRevocationConfirmation({
  controllerId,
  checked,
  onCheckedChange,
}: {
  controllerId: number;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const { t } = useWagoTranslations();
  // Fetched each time a dialog opens, so the list is current when the operator confirms.
  const removal = useControllerRemovalQuery(controllerId).data;
  const servers = useMqttServersQuery().data;
  useEffect(() => {
    onCheckedChange(false);
    // Only when the dialog opens; the parent's setter changes identity with every render.
  }, []);
  if (!removal?.manualRevocationRequired) return null;

  return (
    <>
      <StatusAlert status="warning" title={t('remove.manualTitle')}>
        {t('remove.manualWarning')}
        <ul className="wg:list-disc wg:pl-5 wg:wrap-anywhere">
          {removal.credentials.map((credential) => (
            <li key={`${credential.mqttServerId}:${credential.username}`}>
              {t('remove.manualCredential', {
                username: credential.username,
                vhost: credential.vhost,
                server:
                  servers?.find((server) => server.id === credential.mqttServerId)?.name ??
                  `#${credential.mqttServerId}`,
              })}
            </li>
          ))}
        </ul>
      </StatusAlert>
      <Checkbox isSelected={checked} onChange={onCheckedChange}>
        <Checkbox.Content className="wg:items-start">
          <Checkbox.Control className="wg:mt-0.5">
            <Checkbox.Indicator />
          </Checkbox.Control>
          {t('remove.manualConfirm')}
        </Checkbox.Content>
      </Checkbox>
    </>
  );
}
