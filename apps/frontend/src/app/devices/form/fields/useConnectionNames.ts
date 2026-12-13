import { useMqttServersGetAll } from '@attraccess/react-query-client';
import type { DraftConnection } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

/** Connections have no names of their own: they go by their server or address. */
export function useConnectionNames(): (connection: DraftConnection) => string {
  const { t } = useFormTranslations();
  const { data: servers = [] } = useMqttServersGetAll();
  return (connection) => {
    if (connection.kind === 'http') {
      return connection.baseUrl ? t('connections.httpNamed', { name: connection.baseUrl }) : t('connections.http');
    }
    const name = servers.find(({ id }) => id === connection.serverId)?.name;
    return name ? t('connections.mqttNamed', { name }) : t('connections.mqtt');
  };
}
