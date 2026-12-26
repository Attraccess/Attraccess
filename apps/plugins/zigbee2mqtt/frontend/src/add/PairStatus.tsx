// The pairing window: how long it is still open, or why it is not.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ProgressBar } from '@heroui/react';
import type { Bridge, Pairing } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { serverNameOf } from '../shared/serverNameOf';

/** How long Zigbee2MQTT keeps the network open, in seconds. */
export const WINDOW_SECONDS = 254;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

interface Props {
  bridge: Bridge;
  state: Pairing | undefined;
  /** No device is being read or waits for a name: what to do with the next one is said. */
  isWaiting: boolean;
  /** There are several connections, so the open window says which one it belongs to. */
  isOneOfSeveral: boolean;
  /** The window closed because its time was up, not because somebody stopped it. */
  ranOut: boolean;
}

export function PairStatus({ bridge, state, isWaiting, isOneOfSeveral, ranOut }: Props) {
  const { t } = useZigbeeTranslations();
  if (state?.open) {
    return (
      <div className="zz:flex zz:flex-col zz:gap-2" data-cy="zigbee-pairing-open">
        {isOneOfSeveral && (
          <p className="zz:font-medium zz:wrap-anywhere">
            {[bridge.name, serverNameOf(bridge), bridge.baseTopic].filter(Boolean).join(' · ')}
          </p>
        )}
        <p>{t('pair.openFor', { time: clock(state.remainingSeconds) })}</p>
        <ProgressBar aria-label={t('pair.title')} value={(state.remainingSeconds / WINDOW_SECONDS) * 100} size="sm">
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
        {isWaiting && <p>{t('pair.waiting')}</p>}
      </div>
    );
  }
  if (bridge.status !== 'online') {
    return <StatusAlert status="warning">{t('pair.notReady', { status: t(`status.${bridge.status}`) })}</StatusAlert>;
  }
  if (!state) return null;
  const timedOut = ranOut && state.devices.length === 0;
  return (
    <StatusAlert status={timedOut ? 'warning' : 'default'}>
      {timedOut ? t('pair.timedOut') : t('pair.closed')}
    </StatusAlert>
  );
}
