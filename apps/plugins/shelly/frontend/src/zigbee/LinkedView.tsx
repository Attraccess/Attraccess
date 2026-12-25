import { Button, ConfirmableButton, DeviceReplacementReport, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi } from './api';
import { backToWifi } from './switchRun';

interface Props {
  hardwareId: string;
  /** The Zigbee device it is now. */
  link: string;
  onChanged(): void;
}

export function LinkedView({ hardwareId, link, onChanged }: Props) {
  const { t } = useShellyTranslations();
  const check = useMutation({
    mutationFn: () => zigbeeApi.previewReplacement('zigbee2mqtt', link, { provider: 'shelly', deviceId: hardwareId }),
  });
  const back = useMutation({ mutationFn: () => backToWifi(zigbeeApi, hardwareId, link) });
  const report = back.data ?? check.data;

  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
      <StatusAlert status={back.isSuccess ? 'success' : 'accent'}>
        {back.isSuccess ? t('zigbee.backDone') : t('zigbee.linked')}
      </StatusAlert>
      {!back.isSuccess && (
        <>
          <Link to={`/devices/zigbee2mqtt/${encodeURIComponent(link)}`} className="sh:text-accent sh:underline">
            {t('zigbee.open')}
          </Link>
          <p>{t('zigbee.backIntro')}</p>
        </>
      )}
      {report && <DeviceReplacementReport flows={report.flows} hidden={report.hidden} />}
      {(check.error ?? back.error) && (
        <StatusAlert status="danger" role="alert">
          {(check.error ?? back.error)?.message}
        </StatusAlert>
      )}
      {back.isSuccess ? (
        <Button variant="secondary" onPress={onChanged}>
          {t('zigbee.continue')}
        </Button>
      ) : check.data ? (
        <ConfirmableButton
          label={t('zigbee.back')}
          status="warning"
          confirm={{ title: t('zigbee.backConfirmTitle'), message: t('zigbee.backConfirmText') }}
          onConfirm={() => back.mutateAsync()}
        />
      ) : (
        <Button variant="secondary" isPending={check.isPending} onPress={() => check.mutate()}>
          {t('zigbee.check')}
        </Button>
      )}
    </div>
  );
}
