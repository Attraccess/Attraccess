import {
  Button,
  ConfirmableButton,
  DeviceReplacementReport,
  FlowLink,
  SelectableCardList,
  StatusAlert,
} from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi, type Bridge, type ZigbeeState } from './api';
import { useSwitchRun } from './useSwitchRun';

const STEPS = ['pairing', 'enabling', 'joining', 'linking', 'converting'] as const;

interface Props {
  hardwareId: string;
  state: ZigbeeState;
  /** The connections that are online. */
  bridges: Bridge[];
  onChanged(): void;
}

export function SwitchView({ hardwareId, state, bridges, onChanged }: Props) {
  const { t } = useShellyTranslations();
  const [chosenBridge, setBridge] = useState<number | null>(null);
  const bridge = bridges.find((candidate) => candidate.id === chosenBridge) ?? bridges[0];
  const run = useSwitchRun(hardwareId);
  const shelly = useQuery({
    queryKey: ['shelly', 'zigbee-flows', hardwareId],
    queryFn: () => zigbeeApi.device('shelly', hardwareId),
  });

  if (run.result) {
    return (
      <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
        <StatusAlert status="success">{t('zigbee.done')}</StatusAlert>
        <DeviceReplacementReport flows={run.result.report.flows} hidden={run.result.report.hidden} />
        {!run.result.reachable && <StatusAlert status="danger">{t('zigbee.noWifi')}</StatusAlert>}
        <Link
          to={`/devices/zigbee2mqtt/${encodeURIComponent(run.result.deviceId)}`}
          className="sh:text-accent sh:underline"
        >
          {t('zigbee.open')}
        </Link>
      </div>
    );
  }
  if (run.step) {
    const current = STEPS.indexOf(run.step);
    return (
      <div className="sh:flex sh:flex-col sh:gap-3" data-cy="shelly-zigbee-progress">
        <h3 className="sh:font-medium">{t('zigbee.switching', { name: state.name })}</h3>
        <ol className="sh:flex sh:flex-col sh:gap-1">
          {STEPS.map((step, index) => (
            <li key={step} className="sh:flex sh:items-center sh:gap-2">
              {index < current ? '✓' : index === current ? <Spinner size="sm" /> : '○'}
              <span className={index > current ? 'sh:text-muted' : ''}>{t(`zigbee.steps.${step}`)}</span>
            </li>
          ))}
        </ol>
        {run.candidates.length > 0 && (
          <>
            <p>{t('zigbee.candidates')}</p>
            <SelectableCardList
              aria-label={t('zigbee.candidates')}
              items={run.candidates}
              getItemId={(device) => device.deviceId}
              getItemTextValue={(device) => device.name}
              renderItem={(device) => (
                <span className="sh:wrap-anywhere">
                  {[device.manufacturer, device.model, device.deviceId].filter(Boolean).join(' · ')}
                </span>
              )}
              selectionMode="single"
              selectedId={null}
              onSelectionChange={(id) => id !== null && run.choose(String(id))}
            />
          </>
        )}
      </div>
    );
  }
  const flows = shelly.data?.flows ?? [];
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
      {state.enabled ? (
        <StatusAlert status="warning">{t('zigbee.halfway')}</StatusAlert>
      ) : (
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
          <Link to="/settings" className="sh:text-accent sh:underline">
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
        {state.enabled ? (
          <>
            <Button isDisabled={!bridge} onPress={() => run.start(bridge.id)}>
              {t('zigbee.continue')}
            </Button>
            <Button
              variant="secondary"
              isPending={run.leaving}
              onPress={() => void run.leave(state.address).then(onChanged)}
            >
              {t('zigbee.goBack')}
            </Button>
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
