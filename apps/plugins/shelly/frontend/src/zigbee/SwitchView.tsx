import { Button, ConfirmableButton, FlowLink, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi, type Bridge, type ZigbeeState } from './api';
import { SwitchDone } from './SwitchDone';
import { SwitchProgress } from './SwitchProgress';
import type { SwitchRun } from './useSwitchRun';

interface Props {
  hardwareId: string;
  state: ZigbeeState;
  /** The connections that are online. */
  bridges: Bridge[];
  run: SwitchRun;
  onChanged(): void;
}

export function SwitchView({ hardwareId, state, bridges, run, onChanged }: Props) {
  const { t } = useShellyTranslations();
  const [chosenBridge, setBridge] = useState<number | null>(null);
  const bridge = bridges.find((candidate) => candidate.id === chosenBridge) ?? bridges[0];
  const shelly = useQuery({
    queryKey: ['shelly', 'zigbee-flows', hardwareId],
    queryFn: () => zigbeeApi.device('shelly', hardwareId),
  });

  if (run.result) return <SwitchDone result={run.result} />;
  if (run.step) return <SwitchProgress name={state.name} step={run.step} run={run} />;
  const flows = shelly.data?.flows ?? [];
  // A Shelly that does not answer is only shown here after a failed step: it may already be on Zigbee.
  const resumes = state.enabled || !state.reachable;
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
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
      {flows.length ? (
        <div className="sh:flex sh:flex-col sh:gap-1">
          <p>{t('zigbee.flows')}</p>
          <ul className="sh:list-disc sh:pl-5">
            {flows.map((flow) => (
              <li key={flow.id}>
                <FlowLink flow={flow} opensNewTab />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        shelly.data && <p>{t('zigbee.noFlows')}</p>
      )}
      {!bridge && (
        <>
          <StatusAlert status="warning">{t('zigbee.noConnection')}</StatusAlert>
          <Link to="/devices/new/zigbee2mqtt" className="sh:text-accent sh:underline">
            {t('zigbee.settings')}
          </Link>
        </>
      )}
      {bridges.length > 1 && (
        <SelectableCardList
          aria-label={t('zigbee.which')}
          items={bridges}
          getItemId={(item) => String(item.id)}
          getItemTextValue={(item) => item.name ?? item.baseTopic}
          renderItem={(item) => <span>{item.name ?? item.baseTopic}</span>}
          selectionMode="single"
          selectedId={String(bridge.id)}
          onSelectionChange={(id) => setBridge(id === null ? null : Number(id))}
        />
      )}
      {run.error && (
        <StatusAlert status="danger" role="alert">
          {run.error}
        </StatusAlert>
      )}
      <div className="sh:flex sh:flex-wrap sh:gap-2">
        {resumes ? (
          <>
            <Button isDisabled={!bridge} onPress={() => run.start(bridge.id)}>
              {t('zigbee.continue')}
            </Button>
            <ConfirmableButton
              label={t('zigbee.goBack')}
              status="warning"
              isPending={run.leaving}
              confirm={{ title: t('zigbee.backConfirmTitle'), message: t('zigbee.confirmText') }}
              onConfirm={() => run.leave(state.address).then(onChanged)}
            />
          </>
        ) : (
          <ConfirmableButton
            label={t('zigbee.start')}
            status="warning"
            isDisabled={!bridge}
            confirm={{ title: t('zigbee.confirmTitle'), message: t('zigbee.confirmText') }}
            onConfirm={() => run.start(bridge.id)}
            data-cy="shelly-switch-to-zigbee"
          />
        )}
      </div>
    </div>
  );
}
