import { useMqttServersGetAll } from '@attraccess/react-query-client';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftConnection, DraftHttpConnection } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

/** Connections have no names of their own: they go by their server or address, and by their login when that is equal. */
export function useConnectionNames(): (connection: DraftConnection) => string {
  const { t } = useFormTranslations();
  const { draft } = useDeviceForm();
  const { data: servers = [] } = useMqttServersGetAll();

  const loginOf = ({ login, headers }: DraftHttpConnection): string => {
    const names = headers.map(({ name }) => name).filter(Boolean);
    if (login.type === 'basic') names.unshift(login.username);
    if (login.type === 'bearer') names.unshift(t('connections.loginTypes.bearer'));
    return names.join(', ') || t('connections.noLogin');
  };
  const addressOf = (connection: DraftHttpConnection): string => {
    const isShared = draft.connections.some(
      (other) => other.kind === 'http' && other.uid !== connection.uid && other.baseUrl === connection.baseUrl,
    );
    return isShared ? `${connection.baseUrl} · ${loginOf(connection)}` : connection.baseUrl;
  };
  return (connection) => {
    if (connection.kind === 'http') {
      return connection.baseUrl ? t('connections.httpNamed', { name: addressOf(connection) }) : t('connections.http');
    }
    const name = servers.find(({ id }) => id === connection.serverId)?.name;
    return name ? t('connections.mqttNamed', { name }) : t('connections.mqtt');
  };
}
