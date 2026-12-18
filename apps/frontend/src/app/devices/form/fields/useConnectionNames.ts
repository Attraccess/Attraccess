import { useDeviceForm } from '../DeviceFormContext';
import type { DraftHttpConnection } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

/**
 * Addresses of an HTTP device have no names of their own: they go by their address, by their login when two share
 * the address, and by their place while the address is empty.
 */
export function useConnectionNames(): (connection: DraftHttpConnection) => string {
  const { t } = useFormTranslations();
  const { draft } = useDeviceForm();
  const http = draft.connections.filter((connection) => connection.kind === 'http');

  const loginOf = ({ login, headers }: DraftHttpConnection): string => {
    const names = headers.map(({ name }) => name).filter(Boolean);
    if (login.type === 'basic') names.unshift(login.username);
    if (login.type === 'bearer') names.unshift(t('connections.loginTypes.bearer'));
    return names.join(', ') || t('connections.noLogin');
  };
  return (connection) => {
    if (!connection.baseUrl) {
      return t('connections.unnamed', { number: http.findIndex(({ uid }) => uid === connection.uid) + 1 });
    }
    const isShared = http.some((other) => other.uid !== connection.uid && other.baseUrl === connection.baseUrl);
    return isShared ? `${connection.baseUrl} · ${loginOf(connection)}` : connection.baseUrl;
  };
}
