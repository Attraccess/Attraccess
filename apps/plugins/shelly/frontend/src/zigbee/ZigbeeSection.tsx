// Settings → Zigbee of a Gen4 Shelly: switching it to Zigbee2MQTT, and back.
import { ErrorAlert, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { LockedNotice } from '../device/LockedNotice';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi } from './api';
import { LeftoverDevices } from './LeftoverDevices';
import { LinkedView } from './LinkedView';
import { StillListed } from './StillListed';
import { SwitchView } from './SwitchView';
import { useBackToWifi } from './useBackToWifi';
import { useBridges } from './useBridges';
import { useFocusOnChange } from './useFocusOnChange';
import { useSwitchRun } from './useSwitchRun';

/** How often a Shelly that does not answer is asked again. */
const UNREACHABLE_POLL_MS = 5_000;

interface Props {
  deviceId: string;
  /** Tells the device page to read again what depends on the link and the flows. */
  onSaved(): void;
}

export function ZigbeeSection({ deviceId, onSaved }: Props) {
  const { t } = useShellyTranslations();
  const state = useQuery({
    queryKey: ['shelly', 'zigbee', deviceId],
    queryFn: () => zigbeeApi.state(deviceId),
    refetchInterval: (query) => (query.state.data?.reachable === false ? UNREACHABLE_POLL_MS : false),
  });
  const bridges = useBridges();
  // What runs, and what it ended with, is kept here: the views come and go while the Shelly restarts.
  const run = useSwitchRun(deviceId, state.data?.reachable, onSaved);
  const back = useBackToWifi(deviceId, onSaved);
  const link = back.isPending || back.isSuccess ? back.variables.deviceId : state.data?.link?.deviceId;

  const shownView = () => {
    if (run.step) return 'progress';
    if (run.result) return 'done';
    if (link && !run.leaving) return back.data?.left ? 'back-done' : 'linked';
    // The notices about a Shelly or a plugin that does not answer come and go by themselves: they take no focus.
    return run.error || run.leaving || state.data?.reachable ? 'start' : null;
  };
  const container = useFocusOnChange<HTMLDivElement>(shownView());

  if (state.isPending || bridges.isPending) return <TableDataLoadingIndicator />;

  const view = () => {
    const switchView = () =>
      state.data && (
        <SwitchView hardwareId={deviceId} state={state.data} bridges={bridges.data?.list ?? []} run={run} />
      );
    if (run.step || run.result || run.leaving) return switchView();
    if (link) {
      return (
        <LinkedView
          hardwareId={deviceId}
          link={link}
          back={back}
          pluginMissing={bridges.data?.pluginMissing === true}
          problem={run.error}
          onChanged={() => {
            run.dismiss();
            void state.refetch().then(() => back.reset());
          }}
        />
      );
    }
    if (run.error) return switchView();
    if (state.error) return <ErrorAlert error={state.error} />;
    if (bridges.data?.pluginMissing) {
      return (
        <div className="sh:flex sh:flex-col sh:items-start sh:gap-2">
          <p>{t('zigbee.notInstalled')}</p>
          <Link to="/settings/plugins" className="sh:text-accent sh:underline">
            {t('zigbee.plugins')}
          </Link>
        </div>
      );
    }
    if (bridges.data?.error) return <ErrorAlert error={bridges.data.error} />;
    if (state.data.radio === false) return <p>{t('zigbee.noRadio')}</p>;
    if (state.data.problem === 'password') return <LockedNotice />;
    if (!state.data.reachable) {
      return <StatusAlert status="warning">{t(`zigbee.errors.${state.data.problem ?? 'unreachable'}`)}</StatusAlert>;
    }
    return switchView();
  };

  return (
    <div ref={container} className="sh:flex sh:flex-col sh:gap-3">
      {run.stillListed && <StillListed deviceId={run.stillListed} />}
      {run.leftovers.length > 0 && <LeftoverDevices devices={run.leftovers} />}
      {view()}
    </div>
  );
}
