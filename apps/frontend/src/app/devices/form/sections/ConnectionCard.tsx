import { WithMqttServers } from '../../shared/WithMqttServers';
import { HeadersEditor } from '../fields/HeadersEditor';
import { MoreSettings } from '../fields/MoreSettings';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import { useConnectionNames } from '../fields/useConnectionNames';
import type { DraftConnection } from '../model/draft';
import { ConnectionTrial } from '../trials/ConnectionTrial';
import { useFormTranslations } from '../useFormTranslations';
import { ItemCard } from './ItemCard';
import { ListeningLine } from './ListeningLine';
import { LoginFields } from './LoginFields';
import { RemoveConnection } from './RemoveConnection';

interface ConnectionCardProps {
  index: number;
  connection: DraftConnection;
  onChange: (connection: DraftConnection) => void;
}

export function ConnectionCard({ index, connection, onChange }: Readonly<ConnectionCardProps>) {
  const { t } = useFormTranslations();
  const nameOf = useConnectionNames();
  const path = `connections.${index}`;
  const isEmpty = connection.kind === 'mqtt' ? connection.serverId === null : connection.baseUrl === '';

  return (
    <ItemCard
      path={path}
      title={nameOf(connection)}
      startsOpen={isEmpty}
      aside={<RemoveConnection connection={connection} />}
    >
      {connection.kind === 'mqtt' ? (
        <WithMqttServers>
          {(items) => (
            <>
              <SelectInput
                path={`${path}.serverId`}
                label={t('connections.server')}
                description={t('connections.serverHint')}
                value={connection.serverId === null ? undefined : String(connection.serverId)}
                items={items}
                onChange={(serverId) => onChange({ ...connection, serverId: Number(serverId) })}
              />
              {connection.serverId !== null && <ListeningLine serverId={connection.serverId} />}
            </>
          )}
        </WithMqttServers>
      ) : (
        <>
          <TextInput
            path={`${path}.baseUrl`}
            label={t('connections.baseUrl')}
            description={t('connections.baseUrlHint')}
            value={connection.baseUrl}
            onChange={(baseUrl) => onChange({ ...connection, baseUrl })}
          />
          <LoginFields
            path={`${path}.login`}
            login={connection.login}
            onChange={(login) => onChange({ ...connection, login })}
          />
          <MoreSettings paths={[`${path}.headers`]}>
            <HeadersEditor
              path={`${path}.headers`}
              headers={connection.headers}
              onChange={(headers) => onChange({ ...connection, headers })}
            />
          </MoreSettings>
        </>
      )}
      {/* A result only counts for what was tested. */}
      <ConnectionTrial key={JSON.stringify(connection)} connectionId={connection.id} />
    </ItemCard>
  );
}
