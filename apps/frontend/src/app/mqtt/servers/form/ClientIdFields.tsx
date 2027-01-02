import { SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { MqttClientIdMode, useMqttServersGetRunningServers } from '@attraccess/react-query-client';
import { FieldError, Input, Label, TextField } from '@heroui/react';
import { ClientIdNameFields } from './ClientIdNameFields';
import { ClientIdsByServerFields } from './ClientIdsByServerFields';
import { usesEnteredClientId } from './clientIdForm';
import type { MqttServerFormValues } from './serverForm';
import { useEditorTranslations } from './useEditorTranslations';

const MODES = [
  MqttClientIdMode.AUTOMATIC,
  MqttClientIdMode.SHARED,
  MqttClientIdMode.PER_SERVER,
  MqttClientIdMode.WITH_SERVER_NAME,
];
const LABEL_ID = 'mqtt-client-id-mode-label';

interface ClientIdFieldsProps {
  values: MqttServerFormValues;
  onChange: (patch: Partial<MqttServerFormValues>) => void;
  /** Marks what the chosen mode still needs. */
  showErrors: boolean;
  dataCyPrefix: string;
}

/** How each API server gets the client ID it connects to the broker with. */
export function ClientIdFields({ values, onChange, showErrors, dataCyPrefix }: Readonly<ClientIdFieldsProps>) {
  const { t } = useEditorTranslations();
  const { data } = useMqttServersGetRunningServers();
  const runningServers = data?.names ?? [];
  const mode = values.clientIdMode ?? MqttClientIdMode.AUTOMATIC;
  const usesServerNames = mode === MqttClientIdMode.PER_SERVER || mode === MqttClientIdMode.WITH_SERVER_NAME;

  return (
    <div className="flex flex-col gap-3 w-full text-foreground">
      <span id={LABEL_ID} className="text-sm font-medium">
        {t('clientId.label')}
      </span>
      <SelectableCardList
        aria-labelledby={LABEL_ID}
        data-cy={`${dataCyPrefix}-client-id-mode`}
        items={MODES}
        getItemId={(item) => item}
        getItemTextValue={(item) => t(`clientId.modes.${item}.title`)}
        getItemDataCy={(item) => `${dataCyPrefix}-client-id-mode-${item}`}
        renderItem={(item) => (
          <>
            <span className="font-medium">{t(`clientId.modes.${item}.title`)}</span>
            <span className="text-sm text-muted">{t(`clientId.modes.${item}.description`)}</span>
          </>
        )}
        selectionMode="single"
        selectedId={mode}
        onSelectionChange={(id) => onChange({ clientIdMode: MODES.find((item) => item === id) })}
      />

      {usesEnteredClientId(mode) && (
        <TextField
          value={values.clientId ?? ''}
          onChange={(clientId) => onChange({ clientId })}
          isInvalid={showErrors && !values.clientId?.trim()}
          isRequired
          maxLength={255}
          className="w-full"
        >
          <Label>{t('clientId.label')}</Label>
          <Input name="clientId" placeholder={t('clientId.placeholder')} data-cy={`${dataCyPrefix}-client-id-input`} />
          <FieldError>{t('clientId.required')}</FieldError>
        </TextField>
      )}

      {mode === MqttClientIdMode.WITH_SERVER_NAME && (
        <ClientIdNameFields
          values={values}
          onChange={onChange}
          runningServers={runningServers}
          dataCyPrefix={dataCyPrefix}
        />
      )}
      {mode === MqttClientIdMode.PER_SERVER && (
        <ClientIdsByServerFields
          entries={values.clientIdsByServer ?? []}
          onChange={(clientIdsByServer) => onChange({ clientIdsByServer })}
          runningServers={runningServers}
          showErrors={showErrors}
          dataCyPrefix={dataCyPrefix}
        />
      )}

      {mode === MqttClientIdMode.SHARED && <StatusAlert status="warning">{t('clientId.sharedHint')}</StatusAlert>}
      {usesServerNames && (
        <StatusAlert status="accent">
          <span className="wrap-anywhere">{t('clientId.serverNamesHint')}</span>
        </StatusAlert>
      )}
    </div>
  );
}
