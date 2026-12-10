import { Spinner } from '@heroui/react';
import { useEffect, useState } from 'react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';
import { useMatterErrorText } from '../useMatterErrorText';
import { isActive } from './api';
import type { BluetoothStartRequest } from './bluetooth/bluetoothApi';
import { BluetoothStep } from './bluetooth/BluetoothStep';
import { TransportStep } from './bluetooth/TransportStep';
import { useBleReaders } from './bluetooth/useBleReaders';
import { useBrowserRelay } from './bluetooth/useBrowserRelay';
import type { MatterBluetoothDevice } from './bluetooth/webBluetoothTypes';
import { CodeEntryStep } from './CodeEntryStep';
import { FailureScreen } from './FailureScreen';
import { FinishStep } from './FinishStep';
import { PrepareStep } from './PrepareStep';
import { ProgressStep } from './ProgressStep';
import { StepIndicator, type FlowStep } from './StepIndicator';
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
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const { canManage, canCommission } = useMatterPermissions();
  const { session, failure } = state;
  const [prepared, setPrepared] = useState(false);
  const [retained, setRetained] = useState<string | null>(null);
  /** A checked code waiting for the choice of transport; memory only, dropped on back, start and leave. */
  const [pending, setPending] = useState<string | null>(null);
  const [transport, setTransport] = useState<'choose' | 'bluetooth'>('choose');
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
    if (session) setPending(null);
  }, [session]);

  const relayId =
    session && isActive(session) && session.bluetooth?.carrier === 'browser' ? session.bluetooth.relayId : null;
  useBrowserRelay(relayId, browserDevice);

  const start = async (code: string, override = false, bluetooth?: BluetoothStartRequest) => {
    // A Bluetooth retry would need the Wi-Fi credentials again: the override retry keeps the code for the network only.
    setRetained(mayOverride && !bluetooth ? code : null);
    try {
      await state.start({
        setupCode: code,
        ...(override ? { attestationOverride: { confirmed: true as const } } : {}),
        ...(bluetooth ? { bluetooth } : {}),
      });
    } catch {
      // A refused override retry keeps the code so it can be tried again; a refused first start keeps it in the field.
      if (!override) setRetained(null);
    }
  };

  let step: FlowStep = prepared ? 'code' : 'prepare';
  if (session) step = session.state === 'succeeded' ? 'finish' : 'progress';
  let view: string = step;
  if (session && !isActive(session) && session.state !== 'succeeded') view = `failure-${session.id}`;
  else if (session) view = `${step}-${session.id}`;
  const container = useFocusOnChange<HTMLDivElement>(state.loading ? null : view);

  const requestError = (kinds: readonly string[]) =>
    failure && kinds.includes(failure.kind) ? errorText(failure.error) : null;

  let body;
  if (state.loading) body = <Spinner data-cy="matter-commissioning-loading" />;
  else if (!session && pending !== null && transport === 'bluetooth') {
    body = (
      <BluetoothStep
        setupCode={pending}
        readers={ble.readers}
        starting={state.starting}
        error={requestError(['start'])}
        onStart={(request, device) => {
          setBrowserDevice(device);
          void start(pending, false, request);
        }}
        onBack={() => setTransport('choose')}
      />
    );
  } else if (!session && pending !== null) {
    body = (
      <TransportStep
        starting={state.starting}
        onNetwork={() => void start(pending)}
        onBluetooth={() => setTransport('bluetooth')}
        onBack={() => setPending(null)}
      />
    );
  } else if (!session) {
    body = prepared ? (
      <CodeEntryStep
        starting={state.starting}
        error={requestError(['load', 'start'])}
        onStart={(code) => {
          // Without Bluetooth on this host the code starts on the network at once, as before ATT-1008.
          if (!ble.available) return void start(code);
          setTransport('choose');
          setPending(code);
        }}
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
          setPending(null);
          setBrowserDevice(null);
          state.reset();
        }}
        onOverride={() => retained && void start(retained, true)}
      />
    );
  }

  const activeError = session && isActive(session) && failure && (failure.kind === 'poll' || failure.kind === 'cancel');
  return (
    <div ref={container} className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-commissioning-flow">
      <StepIndicator current={step} />
      {activeError && (
        <StatusAlert
          status={failure.kind === 'cancel' ? 'danger' : 'warning'}
          title={t(
            failure.kind === 'cancel' ? 'commissioning.progress.cancelFailed' : 'commissioning.progress.pollError',
          )}
          data-cy={failure.kind === 'cancel' ? 'matter-progress-cancel-error' : 'matter-progress-error'}
        >
          {errorText(failure.error)}
        </StatusAlert>
      )}
      {body}
    </div>
  );
}
