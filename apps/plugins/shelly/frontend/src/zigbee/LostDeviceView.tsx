import { ConfirmableButton, FlowLink, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import type { HostDevice } from './api';
import type { LostReason } from './lostReason';
import type { BackToWifi, BackToWifiInput } from './useBackToWifi';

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
  // The dialog closes either way: a failure is shown in the view.
  const run = (mode: BackToWifiInput['mode']) => back.mutateAsync({ deviceId: link, mode }).catch(() => undefined);

  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3" data-cy="shelly-zigbee-lost">
      <StatusAlert status="warning">{t(`zigbee.lost.${reason}`)}</StatusAlert>
      {reason === 'plugin' && (
        <Link to="/settings/plugins" className="sh:text-accent sh:underline">
          {t('zigbee.plugins')}
        </Link>
      )}
      <p>{t('zigbee.lost.intro')}</p>
      {flows.length > 0 && (
        <div className="sh:flex sh:flex-col sh:gap-1">
          <p>{t('zigbee.lost.flows')}</p>
          <ul className="sh:list-disc sh:pl-5">
            {flows.map((flow) => (
              <li key={flow.id}>
                <FlowLink flow={flow} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {back.error && (
        <StatusAlert status="danger" role="alert">
          {back.error.message}
        </StatusAlert>
      )}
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
