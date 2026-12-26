import {
  Button,
  ConfirmableButton,
  DeviceReplacementReport,
  ErrorAlert,
  StatusAlert,
  TableDataLoadingIndicator,
} from '@attraccess/plugins-frontend-ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi } from './api';
import { BackDone } from './BackDone';
import { LostDeviceView } from './LostDeviceView';
import { lostReason } from './lostReason';
import { StepHeading } from './StepHeading';
import type { BackToWifi } from './useBackToWifi';
import { useFocusOnChange } from './useFocusOnChange';
import { useShownError } from './useShownError';

interface Props {
  hardwareId: string;
  /** The Zigbee device it is now. */
  link: string;
  back: BackToWifi;
  /** The Zigbee2MQTT plugin does not answer. */
  pluginMissing: boolean;
  /** What a switch that already linked the device failed with. */
  problem: Error | null;
  onChanged(): void;
}

export function LinkedView({ hardwareId, link, back, pluginMissing, problem, onChanged }: Props) {
  const { t } = useShellyTranslations();
  const shown = useShownError();
  const linked = useQuery({
    queryKey: ['shelly', 'zigbee-linked', link],
    queryFn: () => zigbeeApi.device('zigbee2mqtt', link),
    retry: false,
  });
  const check = useMutation({
    mutationFn: () => zigbeeApi.previewReplacement('zigbee2mqtt', link, { provider: 'shelly', deviceId: hardwareId }),
  });

  // The newest report: going back asks again, and stops when a flow cannot change now.
  const report = back.data?.report ?? check.data;
  const checked = useFocusOnChange<HTMLDivElement>(report ? 'checked' : 'unchecked');

  if (back.data?.left) return <BackDone back={back} onContinue={onChanged} />;
  if (linked.isPending) {
    return (
      <div className="sh:flex sh:flex-col sh:gap-3">
        <StepHeading>{t('zigbee.connection')}</StepHeading>
        <TableDataLoadingIndicator />
      </div>
    );
  }
  // While going back, the device disappears: the view it was started from stays.
  const lost = back.isPending
    ? back.variables.mode !== 'replace'
    : lostReason(linked.data, linked.error, pluginMissing) !== null;
  if (lost) {
    return (
      <LostDeviceView
        link={link}
        reason={lostReason(linked.data, linked.error, pluginMissing) ?? 'device'}
        flows={linked.data?.flows ?? []}
        back={back}
      />
    );
  }

  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3 sh:text-sm">
      <StepHeading>{t('zigbee.connection')}</StepHeading>
      <StatusAlert status="accent">{t('zigbee.linked')}</StatusAlert>
      <Link to={`/devices/zigbee2mqtt/${encodeURIComponent(link)}`} className="sh:text-accent sh:underline">
        {t('zigbee.open')}
      </Link>
      <p>{t('zigbee.backIntro')}</p>
      {report && (
        <div ref={checked} className="sh:flex sh:flex-col sh:gap-3">
          <StepHeading>{t('zigbee.checked')}</StepHeading>
          {report.waiting > 0 && (
            <StatusAlert status="warning" role="alert">
              {t('zigbee.waiting')}
            </StatusAlert>
          )}
          <DeviceReplacementReport flows={report.flows} hidden={report.hidden} />
        </div>
      )}
      <ErrorAlert error={shown(check.error ?? back.error ?? problem)} />
      {report ? (
        <ConfirmableButton
          label={t('zigbee.back')}
          status="warning"
          confirm={{ title: t('zigbee.backConfirmTitle'), message: t('zigbee.backConfirmText') }}
          // The dialog closes either way: a failure is shown above.
          onConfirm={() => back.mutateAsync({ deviceId: link, mode: 'replace' }).catch(() => undefined)}
        />
      ) : (
        <Button variant="secondary" isPending={check.isPending} onPress={() => check.mutate()}>
          {t('zigbee.check')}
        </Button>
      )}
    </div>
  );
}
