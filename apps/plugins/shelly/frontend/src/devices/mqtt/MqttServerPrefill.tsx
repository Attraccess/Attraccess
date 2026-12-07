import { Description, Label, ListBox, Select } from '@heroui/react';
import { useEffect, useState } from 'react';
import { listMqttServers, type AttraccessMqttServer } from '../../api';
import { useShellyTranslations } from '../../i18n';

/**
 * "Prefill from Attraccess MQTT server": the MQTT servers configured in Attraccess. Picking one hands it to
 * `onSelect`, which copies its address and TLS (never its credentials) and selects it for automatic credentials.
 */
export function MqttServerPrefill({
  value,
  onSelect,
  isDisabled,
}: {
  value: number | null;
  onSelect: (server: AttraccessMqttServer) => void;
  isDisabled?: boolean;
}) {
  const { t } = useShellyTranslations();
  const [servers, setServers] = useState<AttraccessMqttServer[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listMqttServers()
      // The host returns them in no particular order.
      .then((list) => !cancelled && setServers([...list].sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const empty = !!servers && servers.length === 0;
  return (
    <Select
      value={value === null ? null : String(value)}
      onChange={(key) => {
        const server = servers?.find((item) => String(item.id) === String(key));
        if (server) onSelect(server);
      }}
      isDisabled={isDisabled || !servers || empty}
      placeholder={t('mqtt.prefill.placeholder')}
      data-cy="shelly-mqtt-prefill"
    >
      <Label>{t('mqtt.prefill.label')}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Description>
        {failed ? t('mqtt.prefill.failed') : empty ? t('mqtt.prefill.empty') : t('mqtt.prefill.description')}
      </Description>
      <Select.Popover>
        <ListBox>
          {(servers ?? []).map((server) => (
            <ListBox.Item
              id={String(server.id)}
              key={server.id}
              textValue={server.name}
              data-cy={`shelly-mqtt-prefill-${server.id}`}
            >
              {t('mqtt.prefill.option', { name: server.name, host: server.host, port: server.port })}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
