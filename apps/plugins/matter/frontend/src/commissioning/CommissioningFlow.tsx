import { Spinner } from '@heroui/react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MATTER_DEVICES_PATH } from '../matterPaths';
import { useMatterPermissions } from '../permissions';
import { useMatterErrorText } from '../useMatterErrorText';
import { isActive } from './api';
import type { BluetoothStartRequest } from './bluetooth/bluetoothApi';
import { bluetoothCarrierUsable, browserBluetoothSupport } from './bluetooth/bluetoothCarriers';
import { BluetoothStep, type BluetoothReason } from './bluetooth/BluetoothStep';
import { useBleReaders } from './bluetooth/useBleReaders';
import { useBrowserRelay } from './bluetooth/useBrowserRelay';
import { forgetWifiName } from './bluetooth/wifiNameMemory';
import type { MatterBluetoothDevice } from './bluetooth/webBluetoothTypes';
import { continuesOverBluetooth, type BluetoothFallback } from './bluetoothFallback';
import { CodeEntryStep } from './CodeEntryStep';
import { FailureScreen } from './FailureScreen';
import { FinishStep } from './FinishStep';
import { ProgressStep } from './ProgressStep';
import { flowStep } from './flowStep';
import { transportOfCode } from './setupCodeDiscriminator';
import { ProgressRequestError } from './ProgressRequestError';
import { StepIndicator } from './StepIndicator';
import type { CommissioningState } from './useCommissioningState';
import { useFocusOnChange } from './useFocusOnChange';

/**
 * The guided flow as a full page: enter or scan the code, the Bluetooth step when the code or the network
 * attempt calls for it, progress, name and finish. The setup code is kept in this component's memory only, never in
 * the URL or storage: while a retry with the attestation override is possible (the sidecar allows it and the person may
 * commission and manage), while the Bluetooth step waits for it, and while a network attempt may continue over
 * Bluetooth. It is dropped as soon as none of these holds, and when the page is left. The session lives in the tab
 * (`useCommissioningState`), so the flow can leave the page for a moment (the sidecar restarting) without losing how a
 * session ended.
 */
export function CommissioningFlow({
  state,
  onAdded,
  onCancel,
}: Readonly<{ state: CommissioningState; onAdded: (nodeId: string) => void; onCancel: () => void }>) {
  const errorText = useMatterErrorText();
  const navigate = useNavigate();
  const { canManage, canCommission } = useMatterPermissions();
  const { session, failure } = state;
  const [retained, setRetained] = useState<string | null>(null);
  /** A checked code waiting in the Bluetooth step; memory only, dropped on back, start and leave. */
  const [pending, setPending] = useState<string | null>(null);
  /** Why the Bluetooth step is shown (BluetoothReason). */
  const [bluetoothReason, setBluetoothReason] = useState<BluetoothReason>('qr');
  /**
   * The code of a network attempt that may continue over Bluetooth (BluetoothFallback); memory only, dropped when that
   * attempt ends any other way, on start again and on leave.
   */
  const [fallback, setFallback] = useState<BluetoothFallback | null>(null);
  /** The next code goes straight to the Bluetooth step: the person chose "Try over Bluetooth" on a failure. */
  const [bluetoothNext, setBluetoothNext] = useState(false);
  /**
   * The code of the current network attempt rules Bluetooth out (a QR code that names the IP network only), so its
   * failure offers no "Try Bluetooth". Unknown after a reload, when the offer stays.
   */
  const [bluetoothRuledOut, setBluetoothRuledOut] = useState(false);
  /** A checked code submitted before the readers were read: it waits for them to decide the transport. */
  const [queued, setQueued] = useState<string | null>(null);
  /** The code back from the Bluetooth step, to show it in the field again; memory only, dropped on start and leave. */
  const [returned, setReturned] = useState<string | null>(null);
  /** The Web Bluetooth device this tab carries while a browser-path session runs. */
  const [browserDevice, setBrowserDevice] = useState<MatterBluetoothDevice | null>(null);
  const ble = useBleReaders(canCommission);
  const browserSupport = useMemo(browserBluetoothSupport, []);
  /** Bluetooth is offered only when the host can carry it and something here can reach a device. */
  const bluetoothUsable = ble.available && bluetoothCarrierUsable(browserSupport, ble.readers);

  // The override needs `matter.devices.commission` and `matter.devices.manage` (backend MATTER_OPERATIONS).
  const mayOverride = canManage && canCommission;
  const attestationFailed = session?.state === 'failed' && session.failure?.code === 'attestation_failed';
  // The code is needed again only for an override retry after a failed attestation; every other case drops it.
  useEffect(() => {
    if (!session) return;
    const overridePossible = mayOverride && session.overrideAvailable;
    if (!overridePossible || (!isActive(session) && !attestationFailed)) setRetained(null);
  }, [session, attestationFailed, mayOverride]);
  useEffect(() => () => setRetained(null), []);
  // The remembered Wi-Fi name lives as long as this page: a sign-out leaves it, so the next person starts empty.
  useEffect(() => forgetWifiName, []);

  /** A network attempt that ended so that it continues over Bluetooth; decided here so no failure frame shows. */
  const fallingBack = continuesOverBluetooth(session, fallback);
  // One effect, because the order matters: a session (started, read again or ended) spends the code waiting in the
  // Bluetooth step and the code for the field; then, when a network attempt ended without finding the device (or was
  // cancelled for Bluetooth), its code goes to the Bluetooth step as a new session: the failed one has released the
  // gate and is audited. Any other end drops the kept code.
  useEffect(() => {
    if (!session) return;
    setPending(null);
    setReturned(null);
    if (fallback === null || isActive(session)) return;
    setFallback(null);
    if (!continuesOverBluetooth(session, fallback)) return;
    setBluetoothReason(fallback.chosen ? 'chosen' : 'not_found');
    setPending(fallback.code);
    state.reset();
  }, [session, fallback]);

  const relayId =
    session && isActive(session) && session.bluetooth?.carrier === 'browser' ? session.bluetooth.relayId : null;
  useBrowserRelay(relayId, browserDevice);

  const start = async (
    code: string,
    override = false,
    bluetooth?: BluetoothStartRequest,
    continueOverBluetooth = false,
  ) => {
    // A Bluetooth retry would need the Wi-Fi credentials again: the override retry keeps the code for the network only.
    setRetained(mayOverride && !bluetooth ? code : null);
    setFallback(continueOverBluetooth ? { code, chosen: false } : null);
    try {
      await state.start({
        setupCode: code,
        ...(override ? { attestationOverride: { confirmed: true as const } } : {}),
        ...(bluetooth ? { bluetooth } : {}),
      });
    } catch {
      // A refused override retry keeps the code so it can be tried again; a refused first start keeps it in the field.
      if (!override) setRetained(null);
      setFallback(null);
    }
  };

  const openBluetoothStep = (code: string, reason: BluetoothReason) => {
    setBluetoothReason(reason);
    setPending(code);
  };

  /**
   * A code entered: the code decides the transport, as phones do. A QR code that names Bluetooth only opens the
   * Bluetooth step; any other code starts on the network and, when the device may also be found over Bluetooth and
   * something here can carry it, continues there if the network attempt does not find it. Without Bluetooth on this
   * host it is the network only. After "Try over Bluetooth" the code goes straight to the Bluetooth step.
   */
  const codeEntered = (code: string) => {
    const transport = transportOfCode(code);
    setBluetoothRuledOut(transport.first === 'network' && !transport.bluetoothFallback);
    if (!ble.available) return void start(code);
    if (bluetoothNext) {
      setBluetoothNext(false);
      return openBluetoothStep(code, 'not_found');
    }
    if (transport.first === 'bluetooth') return openBluetoothStep(code, 'qr');
    void start(code, false, undefined, transport.bluetoothFallback && bluetoothUsable);
  };
  useEffect(() => {
    if (queued === null || ble.loading) return;
    setQueued(null);
    codeEntered(queued);
    // Runs once per queued code, when the readers have been read; `codeEntered` of this render sees them.
  }, [queued, ble.loading]);

  /** Marks whether a cancelled outcome of the network attempt continues over Bluetooth (BluetoothFallback). */
  const chooseBluetooth = (chosen: boolean) =>
    setFallback((kept) => (kept && kept.chosen !== chosen ? { ...kept, chosen } : kept));
  /**
   * Stops the search on the network and continues over Bluetooth with the same code, kept until the session ends. The
   * sidecar only aborts the run: the session reads as cancelled a poll later, and the offer waits for it.
   */
  const switchToBluetooth = async () => {
    chooseBluetooth(true);
    await state.cancel();
  };
  /** The normal Cancel ends on the cancelled screen, even after "Use Bluetooth instead" was pressed. */
  const cancelAttempt = async () => {
    chooseBluetooth(false);
    await state.cancel();
  };
  // A refused cancellation keeps the network attempt running: its outcome is no longer a choice of Bluetooth.
  useEffect(() => {
    if (failure?.kind === 'cancel') chooseBluetooth(false);
  }, [failure]);

  // While falling back, the flow is already on the Bluetooth step: no failure frame, focus goes to its heading.
  const { step, view } = flowStep(fallingBack ? null : session, pending !== null || fallingBack);
  const container = useFocusOnChange<HTMLDivElement>(state.loading ? null : view);

  const requestError = (kinds: readonly string[]) =>
    failure && kinds.includes(failure.kind) ? errorText(failure.error) : null;

  const bluetoothStep = (code: string, reason: BluetoothReason) => (
    <BluetoothStep
      setupCode={code}
      reason={reason}
      readers={ble.readers}
      readersError={ble.readersError}
      starting={state.starting}
      error={requestError(['start'])}
      onStart={(request, device) => {
        setBrowserDevice(device);
        void start(code, false, request);
      }}
      onSearchNetwork={() => void start(code)}
      onBack={() => {
        setReturned(code);
        setPending(null);
      }}
    />
  );

  let body;
  if (state.loading) body = <Spinner data-cy="matter-commissioning-loading" />;
  else if (fallingBack && fallback) body = bluetoothStep(fallback.code, fallback.chosen ? 'chosen' : 'not_found');
  else if (!session && pending !== null) body = bluetoothStep(pending, bluetoothReason);
  else if (!session) {
    body = (
      <CodeEntryStep
        starting={state.starting || queued !== null}
        error={requestError(['load', 'start'])}
        initialValue={returned ?? ''}
        bluetoothNext={bluetoothNext}
        onStart={(code) => (ble.loading ? setQueued(code) : codeEntered(code))}
        onCancel={onCancel}
      />
    );
  } else if (isActive(session)) {
    body = (
      <ProgressStep
        session={session}
        onCancel={cancelAttempt}
        onUseBluetooth={fallback ? switchToBluetooth : undefined}
        switchingToBluetooth={fallback?.chosen === true}
      />
    );
  } else if (session.state === 'succeeded') {
    body = <FinishStep session={session} onDone={state.reset} onOpenDevice={onAdded} />;
  } else {
    const startAgain = (thenBluetooth: boolean) => {
      setRetained(null);
      setFallback(null);
      setPending(null);
      setReturned(null);
      setBrowserDevice(null);
      setBluetoothNext(thenBluetooth);
      setBluetoothRuledOut(false);
      state.reset();
    };
    body = (
      <FailureScreen
        session={session}
        canOverride={mayOverride}
        canRetryOverride={retained !== null}
        overrideBusy={state.starting}
        overrideError={requestError(['start'])}
        onStartAgain={() => startAgain(false)}
        onOverride={() => retained && void start(retained, true)}
        onTryBluetooth={bluetoothUsable && !bluetoothRuledOut ? () => startAgain(true) : undefined}
        onOpenDevice={onAdded}
        // The device may have been added after all: the list of Matter devices, not back to the kind picker.
        onOpenDevices={() => navigate(MATTER_DEVICES_PATH)}
      />
    );
  }

  return (
    <div ref={container} className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-commissioning-flow">
      <StepIndicator current={step} />
      {session && isActive(session) && <ProgressRequestError failure={failure} />}
      {body}
    </div>
  );
}
