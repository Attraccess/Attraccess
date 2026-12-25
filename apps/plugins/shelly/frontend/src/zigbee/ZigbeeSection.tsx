// Settings → Zigbee of a Gen4 Shelly: switching it to Zigbee2MQTT, and back.
import { StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi } from './api';
import { LinkedView } from './LinkedView';
import { SwitchView } from './SwitchView';

export function ZigbeeSection({ deviceId }: { deviceId: string }) {
  const { t } = useShellyTranslations();
  const state = useQuery({ queryKey: ['shelly', 'zigbee', deviceId], queryFn: () => zigbeeApi.state(deviceId) });
  const bridges = useQuery({ queryKey: ['shelly', 'zigbee-bridges'], queryFn: zigbeeApi.bridges, retry: false });

  if (state.isPending || bridges.isPending) return <TableDataLoadingIndicator />;
  if (state.error) return <StatusAlert status="danger">{state.error.message}</StatusAlert>;
  if (state.data.link) {
    return <LinkedView hardwareId={deviceId} link={state.data.link.deviceId} onChanged={() => void state.refetch()} />;
  }
  if (bridges.error) {
    return (
      <div className="sh:flex sh:flex-col sh:items-start sh:gap-2">
        <p>{t('zigbee.notInstalled')}</p>
        <Link to="/settings/plugins" className="sh:text-accent sh:underline">
          {t('zigbee.plugins')}
        </Link>
      </div>
    );
  }
  if (state.data.radio === false) return <p>{t('zigbee.noRadio')}</p>;
  if (!state.data.reachable) {
    return <StatusAlert status="warning">{t('zigbee.unreachable', { problem: state.data.problem })}</StatusAlert>;
  }
  return (
    <SwitchView
      hardwareId={deviceId}
      state={state.data}
      bridges={bridges.data.filter((bridge) => bridge.status === 'online')}
      onChanged={() => void state.refetch()}
    />
  );
}
