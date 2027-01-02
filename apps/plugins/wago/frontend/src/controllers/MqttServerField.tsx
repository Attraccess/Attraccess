import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Label, ListBox, Select } from '@heroui/react';
import { useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { ProgressNote } from './ProgressNote';

interface MqttServerFieldProps {
  serverId: number | null;
  onChange: (serverId: number | null) => void;
}

/** Chooses the MQTT server of a controller; says so while the list loads or when it could not be loaded. */
export function MqttServerField({ serverId, onChange }: MqttServerFieldProps) {
  const { t } = useWagoTranslations();
  const servers = useMqttServersQuery();
  if (!servers.data) {
    if (!servers.isError) return <ProgressNote text={t('management.connection.serversLoading')} />;
    return (
      <div className="wg:flex wg:flex-col wg:items-start wg:gap-2">
        <StatusAlert status="danger" role="alert">
          {t('management.connection.serversFailed')}
        </StatusAlert>
        <Button variant="secondary" onPress={() => void servers.refetch()}>
          {t('management.failure.tryAgain')}
        </Button>
      </div>
    );
  }
  return (
    <Select
      variant="secondary"
      value={serverId === null ? null : String(serverId)}
      onChange={(value) => onChange(value === null ? null : Number(value))}
    >
      <Label>{t('management.connection.server')}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {servers.data.map((server) => (
            <ListBox.Item key={server.id} id={String(server.id)} textValue={server.name}>
              {server.name}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
