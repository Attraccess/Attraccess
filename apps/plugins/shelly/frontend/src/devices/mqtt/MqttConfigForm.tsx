import { LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Label, ListBox, Select } from '@heroui/react';
import { useState } from 'react';
import type { AttraccessMqttServer, MqttTls, ShellyMqttState } from '../../api';
import { useShellyTranslations } from '../../i18n';
import { TextFieldRow } from '../../shared/TextFieldRow';
import { MqttCredentialsFields } from './MqttCredentialsFields';
import { MqttServerPrefill } from './MqttServerPrefill';
import { isLikelyUnreachableHost, prefillFromServer, type MqttFormValues } from './mqttForm';
import type { ProvisioningAvailability } from './useProvisioningAvailability';

const TLS_OPTIONS: readonly MqttTls[] = ['off', 'verify', 'insecure'];

/** The editable MQTT settings of one device. Every field stays editable after a prefill. */
export function MqttConfigForm({
  state,
  values,
  onChange,
  serverId,
  onServerChange,
  availability,
  isDisabled,
}: {
  state: ShellyMqttState;
  values: MqttFormValues;
  onChange: (values: MqttFormValues) => void;
  serverId: number | null;
  onServerChange: (serverId: number) => void;
  /** Whether the selected server can create broker users. */
  availability: ProvisioningAvailability;
  isDisabled?: boolean;
}) {
  const { t } = useShellyTranslations();
  const gen1 = state.generation === 1;
  // A Gen1 device cannot speak TLS: the port copied from a TLS server is then most likely the wrong one.
  const [gen1TlsServer, setGen1TlsServer] = useState(false);
  const patch = (next: Partial<MqttFormValues>) => onChange({ ...values, ...next });
  const fieldsDisabled = isDisabled || !values.enabled;
  const selectServer = (server: AttraccessMqttServer) => {
    onServerChange(server.id);
    setGen1TlsServer(gen1 && server.useTls);
    onChange(prefillFromServer(values, server, state.generation));
  };

  return (
    <div className="sh:flex sh:flex-col sh:gap-4" data-cy="shelly-mqtt-form">
      <LabeledSwitch
        isSelected={values.enabled}
        onChange={(enabled) => patch({ enabled })}
        isDisabled={isDisabled}
        data-cy="shelly-mqtt-enabled"
      >
        {t('mqtt.enabled')}
      </LabeledSwitch>

      {gen1 && values.enabled && !state.enabled && (
        <StatusAlert status="warning" title={t('mqtt.gen1Cloud.title')} data-cy="shelly-mqtt-gen1-cloud">
          {t('mqtt.gen1Cloud.message')}
        </StatusAlert>
      )}

      <MqttServerPrefill value={serverId} onSelect={selectServer} isDisabled={fieldsDisabled} />

      <div className="sh:grid sh:grid-cols-1 sh:gap-3 sh:sm:grid-cols-[1fr_8rem]">
        <TextFieldRow
          label={t('mqtt.host')}
          value={values.host}
          onChange={(host) => patch({ host })}
          placeholder="192.168.1.10"
          required
          isDisabled={fieldsDisabled}
          dataCy="shelly-mqtt-host"
        />
        <TextFieldRow
          label={t('mqtt.port')}
          value={values.port}
          onChange={(port) => patch({ port })}
          required
          inputMode="numeric"
          isDisabled={fieldsDisabled}
          dataCy="shelly-mqtt-port"
        />
      </div>
      {values.enabled && gen1TlsServer && (
        <StatusAlert status="warning" title={t('mqtt.gen1TlsServer.title')} data-cy="shelly-mqtt-gen1-tls-server">
          {t('mqtt.gen1TlsServer.message')}
        </StatusAlert>
      )}
      {values.enabled && isLikelyUnreachableHost(values.host) && (
        <p className="sh:text-sm sh:text-warning" data-cy="shelly-mqtt-host-hint">
          {t('mqtt.hostHint')}
        </p>
      )}

      {gen1 ? (
        <p className="sh:text-sm sh:text-muted" data-cy="shelly-mqtt-tls-unsupported">
          {t('mqtt.tls.unsupported')}
        </p>
      ) : (
        <Select
          value={values.tls}
          onChange={(key) => key !== null && patch({ tls: key as MqttTls })}
          isDisabled={fieldsDisabled}
          data-cy="shelly-mqtt-tls"
        >
          <Label>{t('mqtt.tls.label')}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {TLS_OPTIONS.map((option) => (
                <ListBox.Item id={option} key={option} textValue={t(`mqtt.tls.${option}`)}>
                  {t(`mqtt.tls.${option}`)}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      )}

      <MqttCredentialsFields
        values={values}
        onChange={patch}
        availability={availability}
        provisioningUsername={state.provisioningUsername}
        currentUsername={state.enabled ? state.username : null}
        isDisabled={fieldsDisabled}
      />

      <div className="sh:flex sh:flex-col sh:gap-3">
        <p className="sh:text-sm sh:font-medium">{t('mqtt.advanced')}</p>
        <TextFieldRow
          label={t('mqtt.clientId')}
          value={values.clientId}
          onChange={(clientId) => patch({ clientId })}
          description={gen1 ? t('mqtt.clientIdGen1') : undefined}
          isDisabled={fieldsDisabled}
          dataCy="shelly-mqtt-client-id"
        />
        {!gen1 && (
          <TextFieldRow
            label={t('mqtt.topicPrefix')}
            value={values.topicPrefix}
            onChange={(topicPrefix) => patch({ topicPrefix })}
            isDisabled={fieldsDisabled}
            dataCy="shelly-mqtt-topic-prefix"
          />
        )}
      </div>
    </div>
  );
}
