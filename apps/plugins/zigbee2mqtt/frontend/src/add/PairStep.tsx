// Pairing: choose the connection if there are several, open the network and show who joins. A window that is open
// already, after a reload or from another tab, is shown as it runs.
import { Button, ErrorAlert } from '@attraccess/plugins-frontend-ui';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getPairing, startPairing, stopPairing, type Bridge, type PairingDevice } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { useKeptFocus } from '../shared/useKeptFocus';
import { JoinedDevice } from './JoinedDevice';
import { PairAnnouncement } from './PairAnnouncement';
import { PairStart } from './PairStart';
import { PairStatus, WINDOW_SECONDS } from './PairStatus';

/** How far apart two instances of the API may hear the same join. A device cannot join again that fast. */
const SAME_JOIN_MS = 5_000;
/** A window that closes this long before its end was closed by somebody. */
const EARLY_MS = 5_000;

const putAside = (aside: readonly PairingDevice[], device: PairingDevice) =>
  aside.some((gone) => gone.deviceId === device.deviceId && device.joinedAt - gone.joinedAt < SAME_JOIN_MS);

interface Props {
  bridges: Bridge[];
  onAdded(deviceId: string): void;
  onCancel(): void;
}

export function PairStep({ bridges, onAdded, onCancel }: Props) {
  const { t } = useZigbeeTranslations();
  const container = useKeptFocus<HTMLDivElement>();
  const [chosen, setChosen] = useState<number | null>(null);
  const bridge =
    bridges.find((candidate) => candidate.id === chosen) ??
    bridges.find((candidate) => candidate.pairingOpen) ??
    bridges[0];
  /** Null until pairing runs. */
  const [since, setSince] = useState<number | null>(null);
  const [endsAt, setEndsAt] = useState(0);
  const [dismissed, setDismissed] = useState<readonly PairingDevice[]>([]);
  const start = useMutation({
    mutationFn: () => startPairing(bridge.id),
    onSuccess: (result) => {
      setChosen(bridge.id);
      setSince((previous) => previous ?? result.since);
      setEndsAt(Date.now() + WINDOW_SECONDS * 1000);
    },
  });
  // Also sent while leaving the page: offline, the network is still closed once the connection is back.
  const stop = useMutation({ networkMode: 'online', mutationFn: () => stopPairing(bridge.id) });
  const pairing = useQuery({
    queryKey: ['zigbee2mqtt', 'pairing', bridge.id, since],
    queryFn: () => getPairing(bridge.id, since ?? undefined),
    enabled: since !== null || bridge.pairingOpen,
    placeholderData: keepPreviousData,
    gcTime: 0,
    refetchInterval: 1_000,
  });
  const state = pairing.data;
  const open = state?.open === true;
  // Somebody else opened the window, or this page did before it was reloaded.
  if (since === null && open && !pairing.isPlaceholderData) {
    setChosen(bridge.id);
    setSince(state.since);
  }
  const heardEnd = open ? pairing.dataUpdatedAt + state.remainingSeconds * 1000 : endsAt;
  if (heardEnd !== endsAt) setEndsAt(heardEnd);

  const devices = state?.devices.filter((device) => !putAside(dismissed, device)) ?? [];
  const unnamed = devices.filter((device) => device.status !== 'failed').length;
  const isReady = devices.some((device) => device.status === 'ready');
  const ranOut = pairing.dataUpdatedAt >= endsAt - EARLY_MS;
  const dismiss = (device: PairingDevice) => setDismissed((known) => [...known, device]);
  // Leaving the page loses the cards, so only the last one opens its device.
  const saved = (device: PairingDevice) => {
    if (unnamed > 1) return dismiss(device);
    if (open) stop.mutate();
    onAdded(device.deviceId);
  };

  const running = () => (
    <>
      {state && (
        <PairAnnouncement
          isOpen={open}
          closedText={t(ranOut && state.devices.length === 0 ? 'pair.timedOut' : 'pair.closed')}
          devices={devices}
        />
      )}
      <PairStatus
        bridge={bridge}
        state={state}
        isWaiting={unnamed === 0}
        isOneOfSeveral={bridges.length > 1}
        ranOut={ranOut}
      />
      {devices.map((device) => (
        <JoinedDevice
          key={device.deviceId}
          device={device}
          opensWhenSaved={unnamed <= 1}
          onSaved={() => saved(device)}
          onAnother={() => {
            dismiss(device);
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
        {/* Next to a device that is ready, saving is what comes next. */}
        {state && !open && !isReady && (
          <Button isDisabled={bridge.status !== 'online'} isPending={start.isPending} onPress={() => start.mutate()}>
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
          {/* Who joined stays paired. */}
          {t(state?.devices.length ? 'common.close' : 'common.cancel')}
        </Button>
      </div>
    </>
  );

  return (
    <div ref={container} className="zz:flex zz:flex-col zz:gap-4">
      <h2 tabIndex={-1} data-focus-fallback className="zz:text-lg zz:font-semibold zz:outline-none">
        {t('pair.title')}
      </h2>
      {since === null ? (
        <PairStart
          bridges={bridges}
          bridge={bridge}
          isStarting={start.isPending}
          error={start.error}
          onSelect={setChosen}
          onStart={() => start.mutate()}
          onCancel={onCancel}
        />
      ) : (
        running()
      )}
    </div>
  );
}
