import { Spinner } from '@heroui/react';
import { useEffect, useState } from 'react';
import { useMatterPermissions } from '../permissions';
import { useMatterErrorText } from '../useMatterErrorText';
import { isActive } from './api';
import type { BluetoothStartRequest } from './bluetooth/bluetoothApi';
import { BluetoothStep } from './bluetooth/BluetoothStep';
import { useBleReaders } from './bluetooth/useBleReaders';
import { useBrowserRelay } from './bluetooth/useBrowserRelay';
import type { MatterBluetoothDevice } from './bluetooth/webBluetoothTypes';
import type { BluetoothReason } from './bluetooth/BluetoothStep';
import { CodeEntryStep } from './CodeEntryStep';
import { FailureScreen } from './FailureScreen';
import { FinishStep } from './FinishStep';
import { PrepareStep } from './PrepareStep';
import { ProgressStep } from './ProgressStep';
import { flowStep } from './flowStep';
import { transportOfCode } from './setupCodeDiscriminator';
import { ProgressRequestError } from './ProgressRequestError';
import { StepIndicator } from './StepIndicator';
import type { CommissioningState } from './useCommissioningState';
import { useFocusOnChange } from './useFocusOnChange';

/**
 * The guided flow as a full page: prepare, enter or scan the code, progress, name and finish. The setup code is kept in
 * this component's memory only while a retry with the attestation override is possible (the sidecar allows it and the
 * person may commission and manage), and is dropped as soon as it is not, when the session ends otherwise and when the
 * page is left. The session lives in the tab (`useCommissioningState`), so the flow can leave the page for a moment
 * (the sidecar restarting) without losing how a session ended.
 */
export function CommissioningFlow({ state }: Readonly<{ state: CommissioningState }>) {
  const errorText = useMatterErrorText();
  const { canManage, canCommission } = useMatterPermissions();
  const { session, failure } = state;
  const [prepared, setPrepared] = useState(false);
  const [retained, setRetained] = useState<string | null>(null);
  /** A checked code waiting in the Bluetooth step; memory only, dropped on back, start and leave. */
  const [pending, setPending] = useState<string | null>(null);
  /** Why the Bluetooth step is shown: the QR code names Bluetooth only, or the network attempt found nothing. */
  const [bluetoothReason, setBluetoothReason] = useState<BluetoothReason>('qr');
  /**
   * The code of a network attempt that may continue over Bluetooth when the device is not found on the network;
   * memory only, dropped when that attempt ends any other way, on start again and on leave.
   */
  const [fallback, setFallback] = useState<string | null>(null);
  /** A checked code submitted before the readers were read: it waits for them to decide the transport. */
  const [queued, setQueued] = useState<string | null>(null);
  /** The code back from the Bluetooth step, to show it in the field again; memory only, dropped on start and leave. */
  const [returned, setReturned] = useState<string | null>(null);
  /** The Web Bluetooth device this tab carries while a browser-path session runs. */
  const [browserDevice, setBrowserDevice] = useState<MatterBluetoothDevice | null>(null);
  const ble = useBleReaders(canCommission);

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
  useEffect(() => {
    if (!session) return;
    setPending(null);
    setReturned(null);
  }, [session]);
  // A network attempt that did not find the device continues over Bluetooth, as a new session: the failed one has
  // released the gate and is audited as device_not_found. Any other outcome drops the kept code.
  useEffect(() => {
    if (!session || fallback === null || isActive(session)) return;
    setFallback(null);
    if (session.state !== 'failed' || session.failure?.code !== 'device_not_found' || session.bluetooth) return;
    setBluetoothReason('not_found');
    setPending(fallback);
    state.reset();
  }, [session, fallback]);
  useEffect(() => () => setFallback(null), []);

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
    setFallback(continueOverBluetooth ? code : null);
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

  /**
   * A code entered: the code decides the transport, as phones do. A QR code that names Bluetooth only opens the
   * Bluetooth step; any other code starts on the network and, when the device may also be found over Bluetooth,
   * continues there if the network attempt does not find it. Without Bluetooth on this host it is the network only.
   */
  const codeEntered = (code: string) => {
    if (!ble.available) return void start(code);
    const transport = transportOfCode(code);
    if (transport.first === 'bluetooth') {
      setBluetoothReason('qr');
      setPending(code);
      return;
    }
    void start(code, false, undefined, transport.bluetoothFallback);
  };
  useEffect(() => {
    if (queued === null || ble.loading) return;
    setQueued(null);
    codeEntered(queued);
    // Runs once per queued code, when the readers have been read; `codeEntered` of this render sees them.
  }, [queued, ble.loading]);

  const { step, view } = flowStep(session, prepared, pending !== null);
  const container = useFocusOnChange<HTMLDivElement>(state.loading ? null : view);

  const requestError = (kinds: readonly string[]) =>
    failure && kinds.includes(failure.kind) ? errorText(failure.error) : null;

  let body;
  if (state.loading) body = <Spinner data-cy="matter-commissioning-loading" />;
  else if (!session && pending !== null) {
    body = (
      <BluetoothStep
        setupCode={pending}
        reason={bluetoothReason}
        readers={ble.readers}
        starting={state.starting}
        error={requestError(['start'])}
        onStart={(request, device) => {
          setBrowserDevice(device);
          void start(pending, false, request);
        }}
        onBack={() => {
          setReturned(pending);
          setPending(null);
        }}
      />
    );
  } else if (!session) {
    body = prepared ? (
      <CodeEntryStep
        starting={state.starting || queued !== null}
        error={requestError(['load', 'start'])}
        initialValue={returned ?? ''}
        onStart={(code) => (ble.loading ? setQueued(code) : codeEntered(code))}
      />
    ) : (
      <PrepareStep onContinue={() => setPrepared(true)} />
    );
  } else if (isActive(session)) {
    body = <ProgressStep session={session} onCancel={state.cancel} />;
  } else if (session.state === 'succeeded') {
    body = <FinishStep session={session} onDone={state.reset} />;
  } else {
    body = (
      <FailureScreen
        session={session}
        canOverride={mayOverride}
        canRetryOverride={retained !== null}
        overrideBusy={state.starting}
        overrideError={requestError(['start'])}
        onStartAgain={() => {
          setRetained(null);
          setFallback(null);
          setPending(null);
          setReturned(null);
          setBrowserDevice(null);
          state.reset();
        }}
        onOverride={() => retained && void start(retained, true)}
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
