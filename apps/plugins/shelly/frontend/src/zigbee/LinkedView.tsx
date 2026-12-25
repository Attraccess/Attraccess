import {
  Button,
  ConfirmableButton,
  DeviceReplacementReport,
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
import type { BackToWifi } from './useBackToWifi';

interface Props {
  hardwareId: string;
  /** The Zigbee device it is now. */
  link: string;
  back: BackToWifi;
  /** The Zigbee2MQTT plugin does not answer. */
  pluginMissing: boolean;
  /** What a switch that already linked the device failed with. */
  problem: string | null;
  onChanged(): void;
}

export function LinkedView({ hardwareId, link, back, pluginMissing, problem, onChanged }: Props) {
  const { t } = useShellyTranslations();
  const linked = useQuery({
    queryKey: ['shelly', 'zigbee-linked', link],
    queryFn: () => zigbeeApi.device('zigbee2mqtt', link),
    retry: false,
  });
  const check = useMutation({
    mutationFn: () => zigbeeApi.previewReplacement('zigbee2mqtt', link, { provider: 'shelly', deviceId: hardwareId }),
  });

  if (back.isSuccess) return <BackDone back={back} onContinue={onChanged} />;
  if (linked.isPending) return <TableDataLoadingIndicator />;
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
  const error = check.error?.message ?? back.error?.message ?? problem;

  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
      <StatusAlert status="accent">{t('zigbee.linked')}</StatusAlert>
      <Link to={`/devices/zigbee2mqtt/${encodeURIComponent(link)}`} className="sh:text-accent sh:underline">
        {t('zigbee.open')}
      </Link>
      <p>{t('zigbee.backIntro')}</p>
      {check.data && <DeviceReplacementReport flows={check.data.flows} hidden={check.data.hidden} />}
      {error && (
        <StatusAlert status="danger" role="alert">
          {error}
        </StatusAlert>
      )}
      {check.data ? (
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
