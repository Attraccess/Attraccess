import { ServerIcon } from 'lucide-react';
import { WithMqttServers } from '../../shared/WithMqttServers';
import { useDeviceForm } from '../DeviceFormContext';
import { SelectInput } from '../fields/SelectInput';
import type { DraftMqttConnection } from '../model/draft';
import { replaced } from '../model/replaced';
import { ConnectionTrial } from '../trials/ConnectionTrial';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';
import { ListeningLine } from './ListeningLine';

/** The one MQTT server an MQTT device is connected to. */
export function MqttServerSection() {
  const { t } = useFormTranslations();
  const { draft, change } = useDeviceForm();
  const index = draft.connections.findIndex(({ kind }) => kind === 'mqtt');
  const connection = draft.connections[index] as DraftMqttConnection | undefined;
  if (!connection) return null;

  return (
    <FormSection icon={<ServerIcon className="size-4" />} title={t('connections.titleMqtt')}>
      <WithMqttServers>
        {(items) => (
          <SelectInput
            path={`connections.${index}.serverId`}
            label={t('connections.server')}
            description={t('connections.serverHint')}
            value={connection.serverId === null ? undefined : String(connection.serverId)}
            items={items}
            onChange={(serverId) =>
              change((all) => ({
                ...all,
                connections: replaced(all.connections, { ...connection, serverId: Number(serverId) }),
              }))
            }
          />
        )}
      </WithMqttServers>
      {connection.serverId !== null && <ListeningLine serverId={connection.serverId} />}
      {/* A result only counts for what was tested. */}
      <ConnectionTrial key={JSON.stringify(connection)} connectionId={connection.id} />
    </FormSection>
  );
}
