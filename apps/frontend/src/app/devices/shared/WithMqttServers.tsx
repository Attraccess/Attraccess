import type { SystemPermission } from '@attraccess/shared';
import { useMqttServersGetAll } from '@attraccess/react-query-client';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../hooks/useAuth';
import { useSharedTranslations } from './useSharedTranslations';

/** What the page of the MQTT servers needs (see the routes). */
const SERVERS_PERMISSION: SystemPermission = 'resources.update';

interface WithMqttServersProps {
  /** The field to choose a server; not shown when there is none or when they could not be loaded. */
  children: (items: { key: string; label: string }[]) => ReactNode;
}

/** The MQTT servers of Attraccess for a field, the way to the first one, or why there is nothing to choose from. */
export function WithMqttServers({ children }: Readonly<WithMqttServersProps>) {
  const { t } = useSharedTranslations();
  const { hasPermission } = useAuth();
  const { data: servers, isError, isFetching, refetch } = useMqttServersGetAll();

  if (!servers && isError) {
    return (
      <StatusAlert status="danger" title={t('servers.failed')} data-cy="device-mqtt-servers-failed">
        <Button size="sm" variant="secondary" isPending={isFetching} onPress={() => void refetch()}>
          {t('servers.retry')}
        </Button>
      </StatusAlert>
    );
  }
  if (servers?.length === 0) {
    return (
      <p className="text-sm" data-cy="device-no-mqtt-servers">
        {t('servers.none')}
        {/* Only for who may open that page. */}
        {hasPermission(SERVERS_PERMISSION) && (
          <>
            {' '}
            <Link to="/devices/mqtt/servers" className="text-accent hover:underline">
              {t('servers.add')}
            </Link>
          </>
        )}
      </p>
    );
  }
  return children((servers ?? []).map(({ id, name }) => ({ key: String(id), label: name })));
}
