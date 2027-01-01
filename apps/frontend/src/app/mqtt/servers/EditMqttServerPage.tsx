import { Button, PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  useMqttServersGetOneById,
  useMqttServersGetAllKey,
  useMqttServersGetStatusKey,
  useMqttServersUpdateOne,
  UseMqttServersGetOneByIdKeyFn,
} from '@attraccess/react-query-client';
import { Form, Spinner } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useModuleLicense } from '../../../components/licenseRefusal/useModuleLicense';
import { useToastMessage } from '../../../components/toastProvider';
import { useAuth } from '../../../hooks/useAuth';
import { useServerFormValues } from '../../../hooks/useServerFormValues';
import { getApiErrorMessage } from '../../../utils/apiError';
import { PluginSlot } from '../../plugins/PluginSlot';
import { MqttMessageExplorer } from '../explorer/MqttMessageExplorer';
import { MQTT_EXPLORER_PERMISSION } from '../explorer/permission';
import { MQTT_SERVER_DETAIL_SLOT, MqttServerSlotContext } from '../mqtt.slots';
import { AdvancedFields } from './form/AdvancedFields';
import { isClientIdFormValid } from './form/clientIdForm';
import { ConnectionCard } from './form/ConnectionCard';
import { EditorSection } from './form/EditorSection';
import { focusFirstInvalid } from './form/focusFirstInvalid';
import { LoginCard } from './form/LoginCard';
import { TlsCard } from './form/TlsCard';
import {
  EMPTY_SERVER_FORM,
  isValidPort,
  isConnectionFormValid,
  LIST_PATH,
  toFormValues,
  toServerBody,
  type MqttServerFormValues,
} from './form/serverForm';
import { useConnectionTest } from './form/useConnectionTest';
import { useEditorTranslations } from './form/useEditorTranslations';
import { ScadaFeedSection } from './scada/ScadaFeedSection';
import { MqttServerStatusChip } from './status/MqttServerStatusChip';
import { useMqttServerStatuses } from './status/useMqttServerStatuses';
import { useStatusDetail } from './status/useStatusDetail';
import { ConnectionTestResult } from './test/ConnectionTestResult';

const PREFIX = 'edit-mqtt-server-form';
/** The header's Save button sits outside the form and submits it by this id. */
const FORM_ID = 'edit-mqtt-server-form';
/** Everything the page edits. The saved password never reaches the browser, so it is typed anew or cleared. */
const EMPTY_VALUES = { form: EMPTY_SERVER_FORM, clearPassword: false };
const PAGE_CLASS = 'max-w-5xl mx-auto px-4 py-8 flex flex-col gap-6';

export function EditMqttServerPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const id = Number(serverId);
  const { t } = useEditorTranslations();
  const navigate = useNavigate();
  const { success, error: showError } = useToastMessage();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const hasScada = useModuleLicense('scada').status === 'licensed';
  const { statuses, isLoading: statusLoading } = useMqttServerStatuses();
  const status = statuses[String(id)];
  const statusDetail = useStatusDetail(status);

  // Saves and tests tried so far; from the first one on, the fields show what is wrong.
  const [attempts, setAttempts] = useState(0);
  const showErrors = attempts > 0;
  const form = useRef<HTMLFormElement>(null);

  const { data: server, isLoading } = useMqttServersGetOneById({ path: { id } });
  const serverValues = useMemo(() => server && { form: toFormValues(server), clearPassword: false }, [server]);
  const { values: edited, setValues: setEdited } = useServerFormValues({
    serverValues,
    emptyValues: EMPTY_VALUES,
    recordKey: id,
  });
  const { form: values, clearPassword } = edited;
  const test = useConnectionTest({ values, serverId: id, clearPassword });

  const update = useMqttServersUpdateOne(undefined, {
    onSuccess: (saved, { path }) => {
      const serverKey = UseMqttServersGetOneByIdKeyFn({ path: { id: path.id } });
      // Known at once: opened again before the reload, or when that fails, the page must build on what was just saved.
      queryClient.setQueryData(serverKey, saved);
      queryClient.invalidateQueries({ queryKey: serverKey });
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

  const patch = (change: Partial<MqttServerFormValues>) =>
    setEdited((previous) => ({ ...previous, form: { ...previous.form, ...change } }));

  const handleSave = () => {
    // Enter in a field while a save runs would send it twice.
    if (update.isPending) return;
    setAttempts((count) => count + 1);
    if (!isConnectionFormValid(values) || !isClientIdFormValid(values)) return focusFirstInvalid(form.current);
    // Omission keeps the saved secret; an explicit empty string clears it.
    const body = toServerBody(values);
    if (clearPassword) body.password = '';
    update.mutate({ path: { id }, body });
  };

  const handleTest = () => {
    setAttempts((count) => count + 1);
    if (!values.host.trim() || !isValidPort(values.port) || !isClientIdFormValid(values)) {
      return focusFirstInvalid(form.current);
    }
    void test.run();
  };

  if (isLoading) {
    return (
      <div className={`${PAGE_CLASS} items-center`}>
        <Spinner color="accent" data-cy="edit-mqtt-server-page-loading-spinner" />
      </div>
    );
  }

  // Only when it was never loaded: a failed refresh must not take away the editor and what was typed.
  if (!server) {
    return (
      <div className={PAGE_CLASS} data-cy="edit-mqtt-server-page-not-found">
        <PageHeader noMargin title={t('edit.title')} backTo={LIST_PATH} />
        <StatusAlert status="danger">{t('edit.notFound')}</StatusAlert>
      </div>
    );
  }

  return (
    <div className={PAGE_CLASS} data-cy="edit-mqtt-server-page">
      <PageHeader
        noMargin
        title={
          // Below md the host's bar truncates only the name, so the chip stays visible.
          <span className="flex flex-wrap items-center gap-3">
            <span data-title-text>{server.name}</span>
            {!statusLoading && <MqttServerStatusChip status={status} data-cy="edit-mqtt-server-status-chip" />}
          </span>
        }
        subtitle={statusDetail ? <span data-cy="edit-mqtt-server-status-detail">{statusDetail}</span> : undefined}
        backTo={LIST_PATH}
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
            dataCy: `${PREFIX}-update-button`,
            isPending: update.isPending,
            renderTrigger: (triggerProps) => <Button {...triggerProps} type="submit" form={FORM_ID} />,
          },
        ]}
      />

      <ConnectionTestResult
        result={test.result}
        requestError={test.requestError}
        isRunning={test.isRunning}
        isOutdated={test.isOutdated}
        isUnsavedForm
        data-cy="edit-mqtt-server-test-result"
      />

      {/* Enter in a field saves, as before the makeover. The SCADA feed and the explorer stay outside: they are not
          part of the server and have fields of their own. */}
      <Form
        ref={form}
        id={FORM_ID}
        validationBehavior="aria"
        onSubmit={(event) => {
          event.preventDefault();
          handleSave();
        }}
        className="flex flex-col gap-6"
        data-cy={PREFIX}
      >
        <ConnectionCard values={values} onChange={patch} showErrors={showErrors} dataCyPrefix={PREFIX} />
        <LoginCard
          values={values}
          onChange={patch}
          dataCyPrefix={PREFIX}
          hasSavedPassword={server.hasPassword}
          clearPassword={clearPassword}
          onClearPasswordChange={(clear) => setEdited((previous) => ({ ...previous, clearPassword: clear }))}
        />
        <TlsCard values={values} onChange={patch} dataCyPrefix={PREFIX} />

        <EditorSection
          id="advanced"
          title={t('sections.advanced')}
          hasError={showErrors && !isClientIdFormValid(values)}
          attempt={attempts}
          data-cy={`${PREFIX}-advanced-section`}
        >
          <AdvancedFields values={values} onChange={patch} showErrors={showErrors} dataCyPrefix={PREFIX} />
        </EditorSection>
      </Form>

      {hasScada && hasPermission('resources.update') && (
        <EditorSection id="scada" title={t('sections.scada')} data-cy="edit-mqtt-server-scada-section">
          <ScadaFeedSection mqttServerId={server.id} embedded />
        </EditorSection>
      )}

      {hasPermission(MQTT_EXPLORER_PERMISSION) && (
        <EditorSection
          id="explorer"
          title={t('sections.explorer')}
          unmountWhenClosed
          data-cy="edit-mqtt-server-explorer-section"
        >
          <MqttMessageExplorer mqttServerId={server.id} hideTitle />
        </EditorSection>
      )}

      <PluginSlot<MqttServerSlotContext> slotId={MQTT_SERVER_DETAIL_SLOT} context={{ mqttServerId: server.id }} />
    </div>
  );
}
