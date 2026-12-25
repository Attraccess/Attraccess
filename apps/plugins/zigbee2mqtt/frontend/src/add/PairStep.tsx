// Pairing: choose the installation if there are several, open the network and show who joins.
import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ProgressBar } from '@heroui/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getPairing, startPairing, stopPairing, type Bridge } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { ErrorAlert } from '../shared/ErrorAlert';
import { JoinedDevice } from './JoinedDevice';

/** How long Zigbee2MQTT keeps the network open, in seconds. */
const WINDOW_SECONDS = 254;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

interface Props {
  bridges: Bridge[];
  onAdded(deviceId: string): void;
  onCancel(): void;
}

export function PairStep({ bridges, onAdded, onCancel }: Props) {
  const { t } = useZigbeeTranslations();
  const [chosen, setChosen] = useState<number | null>(null);
  const bridge = bridges.find((candidate) => candidate.id === chosen) ?? bridges[0];
  const [since, setSince] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const start = useMutation({
    mutationFn: () => startPairing(bridge.id),
    onSuccess: (result) => {
      setDismissed([]);
      setSince((previous) => previous ?? result.since);
    },
  });
  const stop = useMutation({ mutationFn: () => stopPairing(bridge.id) });
  const pairing = useQuery({
    queryKey: ['zigbee2mqtt', 'pairing', bridge.id, since],
    queryFn: () => getPairing(bridge.id, since as number),
    enabled: since !== null,
    refetchInterval: 1_000,
  });
  const state = pairing.data;
  const devices = state?.devices.filter((device) => !dismissed.includes(device.deviceId)) ?? [];
  const open = state?.open === true;

  if (since === null) {
    return (
      <div className="zz:flex zz:flex-col zz:gap-4">
        <h2 className="zz:text-lg zz:font-semibold">{t('pair.title')}</h2>
        <p className="zz:text-sm zz:text-muted">{t('pair.hint')}</p>
        {bridges.length > 1 && (
          <SelectableCardList
            aria-label={t('pair.which')}
            items={bridges}
            getItemId={(item) => String(item.id)}
            getItemTextValue={(item) => item.name ?? item.baseTopic}
            renderItem={(item) => <span className="zz:wrap-anywhere">{item.name ?? item.baseTopic}</span>}
            selectionMode="single"
            selectedId={String(bridge.id)}
            onSelectionChange={(id) => setChosen(id === null ? null : Number(id))}
          />
        )}
        {bridge.status !== 'online' && (
          <StatusAlert status="warning">{t('pair.notReady', { status: t(`status.${bridge.status}`) })}</StatusAlert>
        )}
        <ErrorAlert error={start.error} />
        <div className="zz:flex zz:flex-wrap zz:gap-2">
          <Button
            isDisabled={bridge.status !== 'online'}
            isPending={start.isPending}
            onPress={() => start.mutate()}
            data-cy="zigbee-start-pairing"
          >
            {t('pair.start')}
          </Button>
          <Button variant="secondary" onPress={onCancel}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="zz:flex zz:flex-col zz:gap-4">
      {open ? (
        <div className="zz:flex zz:flex-col zz:gap-2" data-cy="zigbee-pairing-open">
          <p>{t('pair.openFor', { time: clock(state.remainingSeconds) })}</p>
          <ProgressBar aria-label={t('pair.title')} value={(state.remainingSeconds / WINDOW_SECONDS) * 100} size="sm">
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
          {devices.length === 0 && <p className="zz:text-muted">{t('pair.waiting')}</p>}
        </div>
      ) : (
        state && (
          <StatusAlert status={devices.length ? 'default' : 'warning'}>
            {devices.length ? t('pair.closed') : t('pair.timedOut')}
          </StatusAlert>
        )
      )}
      {devices.map((device) => (
        <JoinedDevice
          key={device.deviceId}
          device={device}
          onSaved={(deviceId) => {
            if (open) stop.mutate();
            onAdded(deviceId);
          }}
          onAnother={() => {
            setDismissed((known) => [...known, device.deviceId]);
            if (!open) start.mutate();
          }}
        />
      ))}
      <ErrorAlert error={pairing.error ?? stop.error ?? start.error} />
      <div className="zz:flex zz:flex-wrap zz:gap-2">
        {open && (
          <Button
            variant="secondary"
            isPending={stop.isPending}
            onPress={() => stop.mutate()}
            data-cy="zigbee-stop-pairing"
          >
            {t('pair.stop')}
          </Button>
        )}
        {state && !open && (
          <Button isPending={start.isPending} onPress={() => start.mutate()}>
            {t('pair.retry')}
          </Button>
        )}
        <Button
          variant="ghost"
          onPress={() => {
            if (open) stop.mutate();
            onCancel();
          }}
        >
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
