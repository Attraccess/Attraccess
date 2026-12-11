import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';
import { matterDevicePath, matterTabPath } from '../matterPaths';
import type { CommissioningSessionView } from './api';
import { CARRIER_REASONS } from './bluetooth/bluetoothApi';
import { OverrideDialog } from './OverrideDialog';
import { StepHeading } from './StepHeading';

/** Codes with their own wording; any other code (a newer backend's) shows the generic text. */
const KNOWN = new Set([
  'invalid_code',
  'device_not_found',
  'pase_failed',
  'attestation_failed',
  'already_commissioned',
  'fabric_full',
  'case_failed',
  'timeout',
  'cancelled',
  'interrupted',
  'internal',
  'network_unsupported',
  'wifi_failed',
  'ble_disconnected',
  'wrong_device',
  'carrier_unavailable',
]);
/** Carrier causes with their own advice; any other (a newer backend's) reads as a generic carrier failure. */
const KNOWN_CARRIER_REASONS: ReadonlySet<string> = new Set(CARRIER_REASONS);

/** A network attempt that did not find the device may try over Bluetooth, where the flow offers it. */
const offersBluetooth = (code: string, session: CommissioningSessionView, onTryBluetooth?: () => void) =>
  code === 'device_not_found' && !session.bluetooth && onTryBluetooth !== undefined;

/**
 * A failed or interrupted session: what happened and what to do next. Starting again always asks for the code again
 * (only the attestation override keeps it, in memory, for that one retry). `canOverride` is the permission to override;
 * `canRetryOverride` says the code is still in memory; `overrideError` is the translated text of a refused retry.
 * `onTryBluetooth`, given when Bluetooth can be used here, offers a network attempt that did not find the device a way
 * to Bluetooth: the code is entered again and goes straight to the Bluetooth step.
 */
export function FailureScreen({
  session,
  canOverride,
  canRetryOverride,
  overrideBusy,
  overrideError,
  onStartAgain,
  onOverride,
  onTryBluetooth,
}: Readonly<{
  session: CommissioningSessionView;
  canOverride: boolean;
  canRetryOverride: boolean;
  overrideBusy: boolean;
  overrideError: string | null;
  onStartAgain: () => void;
  onOverride: () => void;
  onTryBluetooth?: () => void;
}>) {
  const { t } = useMatterTranslations();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState(false);
  const code = session.state === 'interrupted' ? 'interrupted' : (session.failure?.code ?? 'internal');
  const key = KNOWN.has(code) ? code : 'unknown';
  const existingNodeId = session.failure?.existingNodeId;
  const carrierReason = session.failure?.carrierReason;
  const findings = session.failure?.attestationFindings ?? session.attestation?.findings ?? [];
  const status = code === 'cancelled' ? 'accent' : 'danger';
  const showOverride = code === 'attestation_failed' && session.overrideAvailable && canOverride && canRetryOverride;
  const showBluetooth = offersBluetooth(code, session, onTryBluetooth);

  return (
    <div className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-failure-screen" data-code={code}>
      <StepHeading>{t(`commissioning.failure.${key}.title`)}</StepHeading>
      <StatusAlert status={status} data-cy={`matter-failure-${key}`}>
        <span className="mt:block">
          {t(
            key === 'pase_failed' && session.bluetooth
              ? 'commissioning.failure.pase_failed.bluetoothText'
              : `commissioning.failure.${key}.text`,
          )}
        </span>
        {carrierReason && (
          <span className="mt:mt-1 mt:block mt:text-sm" data-cy="matter-failure-carrier" data-reason={carrierReason}>
            {t(`commissioning.carrier.${KNOWN_CARRIER_REASONS.has(carrierReason) ? carrierReason : 'carrier_error'}`)}
          </span>
        )}
        {code === 'attestation_failed' && findings.length > 0 && (
          <span className="mt:mt-1 mt:block mt:text-sm" data-cy="matter-failure-findings">
            {t('commissioning.failure.attestation_failed.findings', { findings: findings.join(', ') })}
          </span>
        )}
        {code === 'attestation_failed' && <TermExplanation term="attestation" className="mt:mt-1" />}
      </StatusAlert>
      {overrideError && (
        <StatusAlert status="danger" title={t('commissioning.override.failed')} data-cy="matter-override-error">
          {overrideError}
        </StatusAlert>
      )}
      <div className="mt:flex mt:flex-wrap mt:gap-2">
        {existingNodeId && (
          <Button
            variant="primary"
            onPress={() => navigate(matterDevicePath(existingNodeId))}
            data-cy="matter-failure-open-device"
          >
            {t('commissioning.failure.openDevice')}
          </Button>
        )}
        {(code === 'interrupted' || (code === 'already_commissioned' && !existingNodeId)) && (
          <Button
            variant="secondary"
            onPress={() => navigate(matterTabPath('devices'))}
            data-cy="matter-failure-open-devices"
          >
            {t('commissioning.failure.openDevices')}
          </Button>
        )}
        {showOverride && (
          <Button variant="danger-soft" onPress={() => setDialog(true)} data-cy="matter-failure-override">
            {t('commissioning.override.start')}
          </Button>
        )}
        {showBluetooth && (
          <Button variant="primary" onPress={onTryBluetooth} data-cy="matter-failure-try-bluetooth">
            {t('commissioning.failure.tryBluetooth')}
          </Button>
        )}
        <Button
          variant={existingNodeId || showBluetooth ? 'tertiary' : 'primary'}
          onPress={onStartAgain}
          data-cy="matter-failure-again"
        >
          {t('commissioning.failure.again')}
        </Button>
      </div>
      <OverrideDialog
        isOpen={dialog}
        findings={findings}
        busy={overrideBusy}
        onClose={() => setDialog(false)}
        onConfirm={() => {
          setDialog(false);
          onOverride();
        }}
      />
    </div>
  );
}
