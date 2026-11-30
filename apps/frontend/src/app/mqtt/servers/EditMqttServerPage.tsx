import { Checkbox, Description, Form, Input, Label, Spinner, TextField } from '@heroui/react';
import { EditMqttServerConnectionSection } from './EditMqttServerConnectionSection';
import { TlsSection } from './TlsSection';
import { ScadaFeedSection } from './scada/ScadaFeedSection';
import { Select } from '../../../components/select/index';
import { PluginSlot } from '../../plugins/PluginSlot';
import { MqttMessageExplorer } from '../explorer/MqttMessageExplorer';
import { MQTT_EXPLORER_PERMISSION } from '../explorer/permission';
import { useAuth } from '../../../hooks/useAuth';
import { MQTT_SERVER_DETAIL_SLOT, MqttServerSlotContext } from '../mqtt.slots';
import { Button, LabeledSwitch, PageHeader, PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { MqttManagementPort, parseManagementPort } from './managementPort';
import { useNavigate, useParams } from 'react-router-dom';
import { useToastMessage } from '../../../components/toastProvider';
import { getApiErrorMessage } from '../../../utils/apiError';
import en from './translations/edit/en.json';
import de from './translations/edit/de.json';
import { useState, useEffect } from 'react';
import {
  useMqttServersUpdateOne,
  useMqttServersGetOneById,
  CreateMqttServerDto,
  useMqttServersGetAllKey,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';

export function EditMqttServerPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { success, error: showError } = useToastMessage();
  const queryClient = useQueryClient();
  const [managementPortInput, setManagementPortInput] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const managementPort = parseManagementPort(managementPortInput);

  const [formValues, setFormValues] = useState<CreateMqttServerDto>({
    name: '',
    host: '',
    port: 1883,
    clientId: '',
    username: '',
    password: '',
    useTls: false,
    caCert: '',
    tlsInsecure: false,
    tlsServername: '',
    defaultPublishQos: 0,
    defaultPublishRetain: false,
    defaultSubscribeQos: 0,
  });

  const {
    data: server,
    isLoading: isLoadingServer,
    isError,
  } = useMqttServersGetOneById({ path: { id: Number(serverId) } });

  useEffect(() => {
    if (server) {
      setClearPassword(false);
      setManagementPortInput(String((server as typeof server & MqttManagementPort).managementPort ?? ''));
      setFormValues({
        name: server.name,
        host: server.host,
        port: server.port,
        clientId: server.clientId ?? '',
        username: server.username ?? '',
        password: '',
        useTls: server.useTls,
        caCert: server.caCert ?? '',
        tlsInsecure: server.tlsInsecure ?? false,
        tlsServername: server.tlsServername ?? '',
        defaultPublishQos: server.defaultPublishQos ?? 0,
        defaultPublishRetain: server.defaultPublishRetain ?? false,
        defaultSubscribeQos: server.defaultSubscribeQos ?? 0,
      });
    }
  }, [server]);

  const updateMqttServer = useMqttServersUpdateOne(undefined, {
    onSuccess: () => {
      success({
        title: t('serverUpdated'),
        description: t('serverUpdatedDesc'),
      });
      queryClient.invalidateQueries({
        queryKey: [useMqttServersGetAllKey],
      });
      navigate('/devices/mqtt/servers');
    },
    onError: (err: Error) => {
      showError({
        title: t('errorGeneric'),
        // The server says why it refused, for example a SCADA feed that would collide.
        description: getApiErrorMessage(err) || t('failedToUpdate'),
      });
    },
  });

  const qosOptions = [0, 1, 2] as const;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverId || managementPort === undefined) return;

    const { password, ...otherValues } = formValues;
    const requestBody: CreateMqttServerDto & MqttManagementPort = { ...otherValues, managementPort };
    // Omission keeps the saved secret; an explicit empty string clears it.
    if (clearPassword) requestBody.password = '';
    else if (password) requestBody.password = password;
    updateMqttServer.mutate({ path: { id: Number(serverId) }, body: requestBody });
  };

  const handleCancel = () => {
    navigate('/devices/mqtt/servers');
  };
  const { hasPermission } = useAuth();

  if (isLoadingServer) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8 flex justify-center">
        <Spinner color="accent" data-cy="edit-mqtt-server-page-loading-spinner" />
      </div>
    );
  }

  if (isError || !server) {
    return null;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 flex flex-col gap-8" data-cy="edit-mqtt-server-page">
      <PageHeader title={t('editMqttServer')} onBack={handleCancel} />

      <Form onSubmit={handleSubmit} className="gap-8" data-cy="edit-mqtt-server-form">
        <EditMqttServerConnectionSection
          formValues={formValues}
          setFormValues={setFormValues}
          managementPortInput={managementPortInput}
          setManagementPortInput={setManagementPortInput}
          managementPort={managementPort}
        />

        <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200 first:pt-0 first:border-t-0">
          <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
            {t('sections.authentication')}
          </h3>
          <TextField
            value={formValues.clientId}
            onChange={(v) => setFormValues((p) => ({ ...p, clientId: v }))}
            className="w-full"
          >
            <Label>{t('clientIdLabel')}</Label>
            <Input
              id="clientId"
              name="clientId"
              placeholder={t('clientIdPlaceholder')}
              data-cy="edit-mqtt-server-form-client-id-input"
            />
          </TextField>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
            <TextField value={formValues.username} onChange={(v) => setFormValues((p) => ({ ...p, username: v }))}>
              <Label>{t('usernameLabel')}</Label>
              <Input
                id="username"
                name="username"
                placeholder={t('usernamePlaceholder')}
                data-cy="edit-mqtt-server-form-username-input"
              />
            </TextField>

            <PasswordInput
              label={t('passwordLabel')}
              description={t('passwordDescription')}
              isDisabled={clearPassword}
              id="password"
              name="password"
              placeholder={t('passwordPlaceholder')}
              value={formValues.password}
              onChange={(v: string) => setFormValues((p) => ({ ...p, password: v }))}
              data-cy="edit-mqtt-server-form-password-input"
              autoComplete="off"
            />
          </div>
          <Checkbox
            isSelected={clearPassword}
            onChange={(selected) => {
              setClearPassword(selected);
              if (selected) setFormValues((prev) => ({ ...prev, password: '' }));
            }}
            data-cy="edit-mqtt-server-form-clear-password-checkbox"
          >
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              {t('clearPasswordLabel')}
            </Checkbox.Content>
            <Description>{t('clearPasswordDescription')}</Description>
          </Checkbox>
        </section>

        <TlsSection
          values={formValues}
          onChange={(patch) => setFormValues((prev) => ({ ...prev, ...patch }))}
          t={t}
          dataCyPrefix="edit-mqtt-server-form"
        />

        <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200 first:pt-0 first:border-t-0">
          <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
            {t('sections.publishDefaults')}
          </h3>
          <Select
            label={t('defaultPublishQosLabel')}
            value={String(formValues.defaultPublishQos ?? 0)}
            onChange={(key) => {
              setFormValues((prev) => ({ ...prev, defaultPublishQos: Number(key) }));
            }}
            data-cy="edit-mqtt-server-form-default-publish-qos-input"
            items={qosOptions.map((option) => ({ key: String(option), label: t(`qosOption.${option}`) }))}
          />

          <LabeledSwitch
            id="defaultPublishRetain"
            name="defaultPublishRetain"
            isSelected={!!formValues.defaultPublishRetain}
            onChange={(checked) => setFormValues((prev) => ({ ...prev, defaultPublishRetain: checked }))}
            data-cy="edit-mqtt-server-form-default-publish-retain-checkbox"
          >
            {t('defaultPublishRetainLabel')}
          </LabeledSwitch>
        </section>

        <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200 first:pt-0 first:border-t-0">
          <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
            {t('sections.subscribeDefaults')}
          </h3>
          <Select
            label={t('defaultSubscribeQosLabel')}
            value={String(formValues.defaultSubscribeQos ?? 0)}
            onChange={(key) => {
              setFormValues((prev) => ({ ...prev, defaultSubscribeQos: Number(key) }));
            }}
            data-cy="edit-mqtt-server-form-default-subscribe-qos-input"
            items={qosOptions.map((option) => ({ key: String(option), label: t(`qosOption.${option}`) }))}
          />
        </section>

        <div className="flex justify-end space-x-3 mt-4 w-full">
          <Button variant="secondary" onPress={handleCancel} data-cy="edit-mqtt-server-form-cancel-button">
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            isPending={updateMqttServer.isPending}
            data-cy="edit-mqtt-server-form-update-button"
          >
            {t('update')}
          </Button>
        </div>
      </Form>

      {hasPermission('resources.update') && <ScadaFeedSection mqttServerId={server.id} />}

      {hasPermission(MQTT_EXPLORER_PERMISSION) && <MqttMessageExplorer mqttServerId={server.id} />}

      <PluginSlot<MqttServerSlotContext> slotId={MQTT_SERVER_DETAIL_SLOT} context={{ mqttServerId: server.id }} />
    </div>
  );
}
