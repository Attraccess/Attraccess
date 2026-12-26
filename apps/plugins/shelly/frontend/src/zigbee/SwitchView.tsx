import { Button, ConfirmableButton, ErrorAlert, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi, type Bridge, type ZigbeeState } from './api';
import { ChooseInstallation } from './ChooseInstallation';
import { ShellyFlows } from './ShellyFlows';
import { StepHeading } from './StepHeading';
import { SwitchDone } from './SwitchDone';
import { SwitchProgress } from './SwitchProgress';
import { useShownError } from './useShownError';
import type { SwitchRun } from './useSwitchRun';

interface Props {
  hardwareId: string;
  state: ZigbeeState;
  /** Every connection, online or not. */
  bridges: Bridge[];
  run: SwitchRun;
}

export function SwitchView({ hardwareId, state, bridges, run }: Props) {
  const { t } = useShellyTranslations();
  const shown = useShownError();
  const [chosenBridge, setBridge] = useState<number | null>(null);
  const online = bridges.filter(({ status }) => status === 'online');
  const bridge = online.find((candidate) => candidate.id === chosenBridge) ?? online[0];
  const shelly = useQuery({
    queryKey: ['shelly', 'zigbee-flows', hardwareId],
    queryFn: () => zigbeeApi.device('shelly', hardwareId),
  });

  if (run.result) return <SwitchDone result={run.result} />;
  if (run.step) return <SwitchProgress name={state.name} step={run.step} run={run} />;
  // A Shelly that does not answer is only shown here after a failed step: it may already be on Zigbee.
  const resumes = state.enabled || !state.reachable;
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3 sh:text-sm">
      <StepHeading>{t('zigbee.start')}</StepHeading>
      {state.enabled && <StatusAlert status="warning">{t('zigbee.halfway')}</StatusAlert>}
      {!resumes && (
        <>
          <p>{t('zigbee.intro')}</p>
          <ul className="sh:list-disc sh:pl-5">
            <li>{t('zigbee.warnRestart')}</li>
            <li>{t('zigbee.warnMatter')}</li>
            <li>{t('zigbee.warnReset')}</li>
          </ul>
        </>
      )}
      <ShellyFlows flows={shelly.data?.flows} failed={shelly.isError} onRetry={() => void shelly.refetch()} />
      {bridges.length === 0 && (
        <>
          <StatusAlert status="warning">{t('zigbee.noConnection')}</StatusAlert>
          <Link to="/devices/new/zigbee2mqtt" className="sh:text-accent sh:underline">
            {t('zigbee.settings')}
          </Link>
        </>
      )}
      {bridges.length > 0 && !bridge && <StatusAlert status="warning">{t('zigbee.offline')}</StatusAlert>}
      {online.length > 1 && <ChooseInstallation bridges={online} selectedId={bridge.id} onSelect={setBridge} />}
      <ErrorAlert error={shown(run.error)} />
      <div className="sh:flex sh:flex-wrap sh:gap-2">
        {resumes ? (
          <>
            <Button isDisabled={!bridge} onPress={() => run.start(bridge.id)}>
              {t('zigbee.continue')}
            </Button>
            <ConfirmableButton
              label={t('zigbee.back')}
              status="warning"
              isPending={run.leaving}
              confirm={{ title: t('zigbee.backConfirmTitle'), message: t('zigbee.confirmText') }}
              onConfirm={() => run.leave(state.address)}
            />
          </>
        ) : (
          <ConfirmableButton
            label={t('zigbee.start')}
            status="warning"
            // What it changes has to be known first.
            isDisabled={!bridge || !shelly.data}
            confirm={{ title: t('zigbee.confirmTitle'), message: t('zigbee.confirmText') }}
            onConfirm={() => run.start(bridge.id)}
            data-cy="shelly-switch-to-zigbee"
          />
        )}
      </div>
    </div>
  );
}
