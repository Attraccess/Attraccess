import { Button, ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { CheckIcon, CircleDotIcon, CircleIcon } from 'lucide-react';
import { useMatterTranslations } from '../i18n';
import { SESSION_STEPS, type CommissioningSessionView, type SessionStep } from './api';
import { StepHeading } from './StepHeading';

/** `connecting_ble` and `network_setup` (joining Wi-Fi) apply only to a device commissioned over Bluetooth. */
const BLUETOOTH_ONLY: readonly SessionStep[] = ['connecting_ble', 'network_setup'];
const shownSteps = (bluetooth: boolean): readonly SessionStep[] =>
  SESSION_STEPS.filter((step) => step !== 'completed' && (bluetooth || !BLUETOOTH_ONLY.includes(step)));

/**
 * Step 3: each protocol step with its live state, and a way to cancel. One status line announces the current step to
 * screen readers; the list itself is not live, so a change is read once instead of the whole list. `onUseBluetooth` is
 * given while a network attempt may continue over Bluetooth: as long as the device is being searched for, the step says
 * so and offers to switch to Bluetooth now. `switchingToBluetooth` holds the offer pending until the cancelled attempt
 * is read back (the flow then opens the Bluetooth step), or the cancellation fails.
 */
export function ProgressStep({
  session,
  onCancel,
  onUseBluetooth,
  switchingToBluetooth = false,
}: Readonly<{
  session: CommissioningSessionView;
  onCancel: () => Promise<void>;
  onUseBluetooth?: () => Promise<void>;
  switchingToBluetooth?: boolean;
}>) {
  const { t } = useMatterTranslations();
  const SHOWN = shownSteps(session.bluetooth !== undefined);
  const position = session.step ? SESSION_STEPS.indexOf(session.step) : -1;
  // The shown step the session is at (a hidden one counts as the shown step before it).
  const current = [...SHOWN].reverse().find((step) => SESSION_STEPS.indexOf(step) <= position) ?? SHOWN[0];
  const offerBluetooth = onUseBluetooth !== undefined && !session.bluetooth && current === 'discovering';
  return (
    <div className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-progress-step">
      <StepHeading>{t('commissioning.progress.title')}</StepHeading>
      <p role="status" className="mt:sr-only" data-cy="matter-progress-current">
        {t('commissioning.progress.current', { step: t(`commissioning.progress.step.${current}`) })}
      </p>
      <ol className="mt:flex mt:flex-col mt:gap-2">
        {SHOWN.map((step) => {
          const at = SESSION_STEPS.indexOf(step);
          const state =
            at < position ? 'done' : at === position || (position < 0 && step === SHOWN[0]) ? 'running' : 'waiting';
          const Icon = state === 'done' ? CheckIcon : state === 'running' ? CircleDotIcon : CircleIcon;
          return (
            <li
              key={step}
              className={`mt:flex mt:items-center mt:gap-2 ${state === 'waiting' ? 'mt:text-muted' : ''}`}
              data-cy={`matter-progress-${step}`}
              data-state={state}
            >
              <Icon className="mt:h-4 mt:w-4" aria-hidden />
              <span>{t(`commissioning.progress.step.${step}`)}</span>
              <span className="mt:sr-only">{t(`commissioning.progress.state.${state}`)}</span>
            </li>
          );
        })}
      </ol>
      {/* One hint: a network attempt that may continue over Bluetooth says that instead of how long it takes. */}
      {offerBluetooth ? (
        <p className="mt:text-sm mt:text-muted" data-cy="matter-progress-bluetooth-fallback">
          {t('commissioning.progress.bluetoothFallback')}
        </p>
      ) : (
        <p className="mt:text-sm mt:text-muted">
          {t(session.bluetooth ? 'commissioning.progress.bluetoothHint' : 'commissioning.progress.hint')}
        </p>
      )}
      <div className="mt:flex mt:flex-wrap mt:gap-2">
        {offerBluetooth && (
          <Button
            variant="secondary"
            isPending={switchingToBluetooth}
            onPress={() => void onUseBluetooth?.()}
            data-cy="matter-progress-use-bluetooth"
          >
            {t('commissioning.progress.useBluetooth')}
          </Button>
        )}
        <ConfirmableButton
          label={t('commissioning.progress.cancel')}
          status="warning"
          onConfirm={onCancel}
          confirm={{
            title: t('commissioning.progress.cancelTitle'),
            message: t('commissioning.progress.cancelText'),
            confirmLabel: t('commissioning.progress.cancelConfirm'),
            cancelLabel: t('commissioning.progress.cancelKeep'),
            'data-cy': 'matter-progress-cancel-dialog',
            confirmDataCy: 'matter-progress-cancel-confirm',
          }}
          data-cy="matter-progress-cancel"
        />
      </div>
    </div>
  );
}
