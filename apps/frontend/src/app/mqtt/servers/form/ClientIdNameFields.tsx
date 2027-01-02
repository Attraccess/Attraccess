import { mqttClientIdWithServerName } from '@attraccess/application-models';
import { MqttClientIdNamePosition } from '@attraccess/react-query-client';
import { Select } from '../../../../components/select/index';
import type { MqttServerFormValues } from './serverForm';
import { useEditorTranslations } from './useEditorTranslations';

interface ClientIdNameFieldsProps {
  values: MqttServerFormValues;
  onChange: (patch: Partial<MqttServerFormValues>) => void;
  runningServers: string[];
  dataCyPrefix: string;
}

/** Where the server's name goes, with the client IDs that come out for the servers running now. */
export function ClientIdNameFields({
  values,
  onChange,
  runningServers,
  dataCyPrefix,
}: Readonly<ClientIdNameFieldsProps>) {
  const { t } = useEditorTranslations();
  const position = values.clientIdNamePosition ?? MqttClientIdNamePosition.AFTER;
  const clientId = values.clientId?.trim() ? values.clientId : t('clientId.placeholder');

  return (
    <>
      <Select
        label={t('clientId.position.label')}
        value={position}
        onChange={(key) =>
          onChange({
            clientIdNamePosition:
              key === MqttClientIdNamePosition.BEFORE
                ? MqttClientIdNamePosition.BEFORE
                : MqttClientIdNamePosition.AFTER,
          })
        }
        items={[MqttClientIdNamePosition.AFTER, MqttClientIdNamePosition.BEFORE].map((key) => ({
          key,
          label: t(`clientId.position.${key}`),
        }))}
        data-cy={`${dataCyPrefix}-client-id-name-position`}
      />
      {runningServers.length > 0 && (
        <div className="text-sm" data-cy={`${dataCyPrefix}-client-id-preview`}>
          <span className="text-muted">{t('clientId.preview')}</span>
          <ul>
            {runningServers.map((name) => (
              <li key={name} className="font-mono wrap-anywhere">
                {mqttClientIdWithServerName(clientId, name, position)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
