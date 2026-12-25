import { ConfirmableButton, ErrorAlert, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import type { HostDevice } from './api';
import { FlowsByHand } from './FlowsByHand';
import type { LostReason } from './lostReason';
import { StepHeading } from './StepHeading';
import type { BackToWifi, BackToWifiInput } from './useBackToWifi';
import { useShownError } from './useShownError';

interface Props {
  link: string;
  reason: LostReason;
  /** The flows that still name the Zigbee device. */
  flows: HostDevice['flows'];
  back: BackToWifi;
}

/** A Shelly whose Zigbee device cannot be reached any more: it can still leave Zigbee, but its flows stay. */
export function LostDeviceView({ link, reason, flows, back }: Props) {
  const { t } = useShellyTranslations();
  const shown = useShownError();
  // The dialog closes either way: a failure is shown in the view.
  const run = (mode: BackToWifiInput['mode']) =>
    back.mutateAsync({ deviceId: link, mode, byHand: flows }).catch(() => undefined);

  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3" data-cy="shelly-zigbee-lost">
      <StepHeading>{t('zigbee.connection')}</StepHeading>
      <StatusAlert status="warning">{t(`zigbee.lost.${reason}`)}</StatusAlert>
      {reason === 'plugin' && (
        <Link to="/settings/plugins" className="sh:text-accent sh:underline">
          {t('zigbee.plugins')}
        </Link>
      )}
      <p>{t('zigbee.lost.intro')}</p>
      <FlowsByHand flows={flows} />
      <ErrorAlert error={shown(back.error)} />
      <div className="sh:flex sh:flex-wrap sh:gap-2">
        <ConfirmableButton
          label={t('zigbee.back')}
          status="warning"
          confirm={{ title: t('zigbee.backConfirmTitle'), message: t('zigbee.confirmText') }}
          onConfirm={() => run('leave')}
        />
        {back.error && (
          <ConfirmableButton
            label={t('zigbee.lost.forget')}
            status="warning"
            confirm={{ title: t('zigbee.lost.forgetTitle'), message: t('zigbee.lost.forgetText') }}
            onConfirm={() => run('forget')}
          />
        )}
      </div>
    </div>
  );
}
