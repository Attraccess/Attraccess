import { AlertStatusIcon, PageHeader } from '@attraccess/plugins-frontend-ui';
import {
  useMqttServersGetOneById,
  useMqttServersGetAllKey,
  useMqttServersGetStatusKey,
  useMqttServersUpdateOne,
  type CreateMqttServerDto,
} from '@attraccess/react-query-client';
import { Alert, AlertContent, AlertDescription, Spinner } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useToastMessage } from '../../../components/toastProvider';
import { useAuth } from '../../../hooks/useAuth';
import { getApiErrorMessage } from '../../../utils/apiError';
import { PluginSlot } from '../../plugins/PluginSlot';
import { MqttMessageExplorer } from '../explorer/MqttMessageExplorer';
import { MQTT_EXPLORER_PERMISSION } from '../explorer/permission';
import { MQTT_SERVER_DETAIL_SLOT, MqttServerSlotContext } from '../mqtt.slots';
import { AdvancedFields } from './form/AdvancedFields';
import { ConnectionCard } from './form/ConnectionCard';
import { EditorSection } from './form/EditorSection';
import { LoginCard } from './form/LoginCard';
import { TlsCard } from './form/TlsCard';
import { EMPTY_SERVER_FORM, isValidPort, type MqttServerFormValues } from './form/serverForm';
import { useConnectionTest } from './form/useConnectionTest';
import { useEditorTranslations } from './form/useEditorTranslations';
import { ScadaFeedSection } from './scada/ScadaFeedSection';
import { MqttServerStatusChip, useStatusDetail } from './status/MqttServerStatusChip';
import { useMqttServerStatuses } from './status/useMqttServerStatuses';
import { ConnectionTestResult } from './test/ConnectionTestResult';

const PREFIX = 'edit-mqtt-server-form';

/** Where to go after a save: back to the server list, as before. */
const LIST_PATH = '/devices/mqtt/servers';

export function EditMqttServerPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const id = Number(serverId);
  const { t } = useEditorTranslations();
  const navigate = useNavigate();
  const { success, error: showError } = useToastMessage();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const statuses = useMqttServerStatuses();
  const status = statuses[String(id)];
  const statusDetail = useStatusDetail(status);

  const [values, setValues] = useState<MqttServerFormValues>(EMPTY_SERVER_FORM);
  const [clearPassword, setClearPassword] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const { data: server, isLoading, isError } = useMqttServersGetOneById({ path: { id } });
  const test = useConnectionTest({ values, serverId: id, clearPassword });

  useEffect(() => {
    if (!server) return;
    setClearPassword(false);
    setValues({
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
  }, [server]);

  const update = useMqttServersUpdateOne(undefined, {
    onSuccess: () => {
      success({ title: t('edit.saved'), description: t('edit.savedDesc') });
      queryClient.invalidateQueries({ queryKey: [useMqttServersGetAllKey] });
      queryClient.invalidateQueries({ queryKey: [useMqttServersGetStatusKey] });
      navigate(LIST_PATH);
    },
    onError: (err: Error) => {
      showError({
        title: t('edit.errorGeneric'),
        // The server says why it refused, for example a SCADA feed that would collide.
        description: getApiErrorMessage(err) || t('edit.failedToUpdate'),
      });
    },
  });

  const patch = (change: Partial<MqttServerFormValues>) => setValues((previous) => ({ ...previous, ...change }));
  const isFormValid = values.name.trim() !== '' && values.host.trim() !== '' && isValidPort(values.port);

  const handleSave = () => {
    setShowErrors(true);
    if (!isFormValid) return;
    const { password, ...others } = values;
    const body: CreateMqttServerDto = { ...others, name: others.name.trim(), host: others.host.trim() };
    // Omission keeps the saved secret; an explicit empty string clears it.
    if (clearPassword) body.password = '';
    else if (password) body.password = password;
    update.mutate({ path: { id }, body });
  };

  const handleTest = () => {
    setShowErrors(true);
    if (!values.host.trim() || !isValidPort(values.port)) return;
    void test.run();
  };

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8 flex justify-center">
        <Spinner color="accent" data-cy="edit-mqtt-server-page-loading-spinner" />
      </div>
    );
  }

  if (isError || !server) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-8 flex flex-col gap-6" data-cy="edit-mqtt-server-page-not-found">
        <PageHeader noMargin title={t('edit.title')} onBack={() => navigate(LIST_PATH)} />
        <Alert status="danger">
          <AlertStatusIcon status="danger" />
          <AlertContent>
            <AlertDescription>{t('edit.notFound')}</AlertDescription>
          </AlertContent>
        </Alert>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 flex flex-col gap-6" data-cy="edit-mqtt-server-page">
      <PageHeader
        noMargin
        title={
          <span className="flex flex-wrap items-center gap-3">
            {server.name}
            <MqttServerStatusChip status={status} data-cy="edit-mqtt-server-status-chip" />
          </span>
        }
        subtitle={statusDetail ? <span data-cy="edit-mqtt-server-status-detail">{statusDetail}</span> : undefined}
        onBack={() => navigate(LIST_PATH)}
        actions={[
          {
            key: 'test',
            label: t('test.button'),
            variant: 'secondary',
            onPress: handleTest,
            isPending: test.isRunning,
            dataCy: `${PREFIX}-test-button`,
          },
          {
            key: 'save',
            label: t('edit.save'),
            variant: 'primary',
            onPress: handleSave,
            isPending: update.isPending,
            dataCy: `${PREFIX}-update-button`,
          },
        ]}
      />

      <ConnectionTestResult test={test} isUnsavedForm data-cy="edit-mqtt-server-test-result" />

      <ConnectionCard values={values} onChange={patch} showErrors={showErrors} dataCyPrefix={PREFIX} />
      <LoginCard
        values={values}
        onChange={patch}
        dataCyPrefix={PREFIX}
        hasSavedPassword
        clearPassword={clearPassword}
        onClearPasswordChange={setClearPassword}
      />
      <TlsCard values={values} onChange={patch} dataCyPrefix={PREFIX} />

      <EditorSection id="advanced" title={t('sections.advanced')} data-cy={`${PREFIX}-advanced-section`}>
        <AdvancedFields values={values} onChange={patch} dataCyPrefix={PREFIX} />
      </EditorSection>

      {hasPermission('resources.update') && (
        <EditorSection id="scada" title={t('sections.scada')} data-cy="edit-mqtt-server-scada-section">
          <ScadaFeedSection mqttServerId={server.id} />
        </EditorSection>
      )}

      {hasPermission(MQTT_EXPLORER_PERMISSION) && (
        <EditorSection id="explorer" title={t('sections.explorer')} data-cy="edit-mqtt-server-explorer-section">
          <MqttMessageExplorer mqttServerId={server.id} />
        </EditorSection>
      )}

      <PluginSlot<MqttServerSlotContext> slotId={MQTT_SERVER_DETAIL_SLOT} context={{ mqttServerId: server.id }} />
    </div>
  );
}
