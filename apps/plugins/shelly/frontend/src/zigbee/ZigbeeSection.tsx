// Settings → Zigbee of a Gen4 Shelly: switching it to Zigbee2MQTT, and back.
import { StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi } from './api';
import { LeftoverDevices } from './LeftoverDevices';
import { LinkedView } from './LinkedView';
import { SwitchView } from './SwitchView';
import { useBackToWifi } from './useBackToWifi';
import { useSwitchRun } from './useSwitchRun';

/** How often a Shelly that does not answer is asked again. */
const UNREACHABLE_POLL_MS = 5_000;

export function ZigbeeSection({ deviceId }: { deviceId: string }) {
  const { t } = useShellyTranslations();
  const state = useQuery({
    queryKey: ['shelly', 'zigbee', deviceId],
    queryFn: () => zigbeeApi.state(deviceId),
    refetchInterval: (query) => (query.state.data?.reachable === false ? UNREACHABLE_POLL_MS : false),
  });
  const bridges = useQuery({ queryKey: ['shelly', 'zigbee-bridges'], queryFn: zigbeeApi.bridges, retry: false });
  // What runs, and what it ended with, is kept here: the views come and go while the Shelly restarts.
  const run = useSwitchRun(deviceId, state.data?.reachable);
  const back = useBackToWifi(deviceId);

  if (state.isPending || bridges.isPending) return <TableDataLoadingIndicator />;

  const link = back.isPending || back.isSuccess ? back.variables.deviceId : state.data?.link?.deviceId;

  const view = () => {
    const switchView = () =>
      state.data && (
        <SwitchView
          hardwareId={deviceId}
          state={state.data}
          bridges={bridges.data?.filter((bridge) => bridge.status === 'online') ?? []}
          run={run}
          onChanged={() => void state.refetch()}
        />
      );
    if (run.step || run.result || run.leaving) return switchView();
    if (link) {
      return (
        <LinkedView
          hardwareId={deviceId}
          link={link}
          back={back}
          pluginMissing={bridges.isError}
          problem={run.error}
          onChanged={() => {
            run.dismiss();
            void state.refetch().then(() => back.reset());
          }}
        />
      );
    }
    if (run.error) return switchView();
    if (state.error) return <StatusAlert status="danger">{state.error.message}</StatusAlert>;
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
    return switchView();
  };

  return (
    <div className="sh:flex sh:flex-col sh:gap-3">
      {run.leftovers.length > 0 && <LeftoverDevices devices={run.leftovers} />}
      {view()}
    </div>
  );
}
