// Set up an off-network Shelly over Web Bluetooth (ATT-502). The radio is in
// the operator's browser; Wi-Fi and admin passwords go browser -> device only.
// The Bluetooth link lives in `useSetupSession`, so it stays open across the steps and is dropped when the add page
// goes away.
import { useCallback } from 'react';
import { useShellyTranslations } from '../../i18n';
import { isWebBluetoothAvailable } from '../../bluetooth/webBluetooth';
import { SetupFooter } from './SetupFooter';
import { SetupPhaseView } from './SetupPhaseView';
import { UnsupportedBrowser } from './UnsupportedBrowser';
import { useSetupSession } from './useSetupSession';

export function BluetoothSetupPanel({
  onAdded,
  onCancel,
  onDone,
}: {
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
  /** Leaves once the setup is done (the device was added, or restarts to be added later). */
  onDone: () => void;
}) {
  const { t } = useShellyTranslations();
  const { phase, connect, run, reset } = useSetupSession(() => undefined);
  const supported = isWebBluetoothAvailable();
  // The link and the steps cannot be interrupted halfway.
  const busy = phase.kind === 'connecting' || phase.kind === 'running';

  const isDone = phase.kind === 'done';
  const close = useCallback(() => {
    if (busy) return;
    reset();
    if (isDone) onDone();
    else onCancel();
  }, [busy, isDone, onCancel, onDone, reset]);

  return (
    <div className="sh:flex sh:flex-col sh:gap-5">
      <p className="sh:text-sm sh:text-muted">{t('ble.description')}</p>
      {supported ? (
        <SetupPhaseView phase={phase} onSubmit={(info, values) => void run(info, values)} />
      ) : (
        <UnsupportedBrowser />
      )}
      <div className="sh:flex sh:flex-wrap sh:justify-end sh:gap-2">
        <SetupFooter
          phase={phase}
          supported={supported}
          busy={busy}
          onSelect={() => void connect()}
          onRetry={reset}
          onClose={close}
          onOpen={onAdded}
        />
      </div>
    </div>
  );
}
