// Finds Zigbee2MQTT on the MQTT servers; entering it by hand is behind "Not listed?".
import { Button, ErrorAlert, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Card, Spinner } from '@heroui/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createBridge, discover, type MqttServer } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { BridgeForm } from '../settings/BridgeForm';
import { useMqttServers } from '../shared/useMqttServers';

interface Props {
  /** Something is connected already, so only another one can be found. */
  hasConnections: boolean;
  onConnected(): void;
  onCancel(): void;
}

export function ConnectStep({ hasConnections, onConnected, onCancel }: Props) {
  const { t } = useZigbeeTranslations();
  const servers = useMqttServers();
  const [manual, setManual] = useState(false);
  const serverIds = servers.data?.map((server) => server.id) ?? [];
  const search = useQuery({
    queryKey: ['zigbee2mqtt', 'discovery', serverIds],
    queryFn: () => discover(serverIds),
    enabled: serverIds.length > 0,
    gcTime: 0,
    // A search takes seconds and asks every server: only the person starts it again.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const connect = useMutation({ mutationFn: createBridge, onSuccess: onConnected });
  const serverName = (id: number) => servers.data?.find((server: MqttServer) => server.id === id)?.name ?? `#${id}`;

  if (servers.isPending) return <TableDataLoadingIndicator />;
  if (servers.error) return <ErrorAlert error={servers.error} />;
  if (serverIds.length === 0) {
    return (
      <div className="zz:flex zz:flex-col zz:items-start zz:gap-3">
        <StatusAlert status="warning">{t('connect.noServer')}</StatusAlert>
        <Link to="/devices/mqtt/servers/new" className="zz:text-accent zz:underline">
          {t('connect.createServer')}
        </Link>
        <Button variant="secondary" onPress={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    );
  }
  if (manual) {
    return <BridgeForm servers={servers.data} onSaved={onConnected} onCancel={() => setManual(false)} />;
  }
  return (
    <div className="zz:flex zz:flex-col zz:gap-4">
      {search.isFetching && (
        <div className="zz:flex zz:items-center zz:gap-3">
          <Spinner size="sm" />
          <p className="zz:text-sm zz:text-muted">{t('connect.searching')}</p>
        </div>
      )}
      {!search.isFetching &&
        search.data?.found.map((found) => (
          <Card key={`${found.mqttServerId} ${found.baseTopic}`} data-cy="zigbee-found">
            <Card.Header>
              <Card.Title className="zz:wrap-anywhere">
                {serverName(found.mqttServerId)} · {found.baseTopic}
              </Card.Title>
              <Card.Description className="zz:wrap-anywhere">
                {t('connect.version', { version: found.version })}
                {found.deviceCount === null ? '' : ` · ${t('connect.devices', { count: found.deviceCount })}`}
              </Card.Description>
            </Card.Header>
            <Card.Footer>
              <Button
                isPending={connect.isPending}
                onPress={() => connect.mutate({ mqttServerId: found.mqttServerId, baseTopic: found.baseTopic })}
                data-cy={`zigbee-connect-${found.baseTopic}`}
              >
                {t('connect.connect')}
              </Button>
            </Card.Footer>
          </Card>
        ))}
      {!search.isFetching && search.data?.found.length === 0 && (
        <div>
          <p>{t(hasConnections ? 'connect.noneOther' : 'connect.none')}</p>
          <p className="zz:text-sm zz:text-muted">{t('connect.noneHint')}</p>
        </div>
      )}
      {!search.isFetching && search.data && search.data.unreachable.length > 0 && (
        <StatusAlert status="warning">
          {t('connect.unreachable', {
            count: search.data.unreachable.length,
            servers: search.data.unreachable.map(serverName).join(', '),
          })}
        </StatusAlert>
      )}
      <ErrorAlert error={search.error ?? connect.error} />
      <div className="zz:flex zz:flex-wrap zz:items-center zz:gap-2">
        <Button variant="secondary" isDisabled={search.isFetching} onPress={() => void search.refetch()}>
          {t('connect.again')}
        </Button>
        <span className="zz:text-sm zz:text-muted">{t('connect.notListed')}</span>
        <Button variant="ghost" onPress={() => setManual(true)} data-cy="zigbee-enter-manually">
          {t('connect.manual')}
        </Button>
      </div>
      <div className="zz:flex zz:justify-end">
        <Button variant="secondary" onPress={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
