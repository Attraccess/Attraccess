import type { DraftHttpConnection } from '../model/httpDraft';
import { useFormTranslations } from '../useFormTranslations';
import { useHttpConnections } from './HttpConnectionsContext';

/**
 * Addresses of an HTTP device have no names of their own: they go by their address, by their login when two share
 * the address, and by their place while the address is empty.
 */
export function useConnectionNames(): (connection: DraftHttpConnection) => string {
  const { t } = useFormTranslations();
  const connections = useHttpConnections();

  const loginOf = ({ login, headers }: DraftHttpConnection): string => {
    const names = headers.map(({ name }) => name).filter(Boolean);
    if (login.type === 'basic') names.unshift(login.username);
    if (login.type === 'bearer') names.unshift(t('connections.loginTypes.bearer'));
    return names.join(', ') || t('connections.noLogin');
  };
  return (connection) => {
    if (!connection.baseUrl) {
      return t('connections.unnamed', { number: connections.findIndex(({ uid }) => uid === connection.uid) + 1 });
    }
    const isShared = connections.some((other) => other.uid !== connection.uid && other.baseUrl === connection.baseUrl);
    return isShared ? `${connection.baseUrl} · ${loginOf(connection)}` : connection.baseUrl;
  };
}
