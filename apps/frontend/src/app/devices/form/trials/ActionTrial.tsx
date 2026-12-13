import { useCustomDevicesTestAction } from '@attraccess/react-query-client';
import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftAction } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { ActionOutcome } from './ActionOutcome';
import { TrialInput } from './TrialInput';
import { TrialProblem } from './TrialProblem';
import { argumentsOf, type TrialValue } from './trialValues';
import { useTrial } from './useTrial';

/** Runs an action for real, after asking: something may start moving. */
export function ActionTrial({ action }: Readonly<{ action: DraftAction }>) {
  const { t } = useFormTranslations();
  const { draft } = useDeviceForm();
  const [entered, setEntered] = useState<Record<string, TrialValue>>({});
  const { mutateAsync } = useCustomDevicesTestAction();
  const { start, result, problem, isPending } = useTrial((device) =>
    mutateAsync({
      body: {
        ...device,
        actionKey: action.key,
        arguments: argumentsOf(action.arguments, entered),
        deviceName: draft.name.trim() || undefined,
      },
    }),
  );

  return (
    <div className="flex flex-col items-start gap-3" aria-live="polite">
      {action.arguments.length > 0 && (
        <fieldset className="grid w-full items-start gap-3 sm:grid-cols-2">
          <legend className="mb-1 text-sm font-medium">{t('trials.actionInputs')}</legend>
          {action.arguments.map((input) => (
            <TrialInput
              key={input.uid}
              input={input}
              value={entered[input.uid]}
              onChange={(value) => setEntered((all) => ({ ...all, [input.uid]: value }))}
            />
          ))}
        </fieldset>
      )}
      <ConfirmableButton
        label={t('trials.action')}
        status="warning"
        // The dialog closes at once: how it went is shown below the button.
        onConfirm={() => void start()}
        isPending={isPending}
        confirm={{
          title: t('trials.actionTitle', { name: action.name || t('unnamed') }),
          message: t('trials.actionText'),
          confirmLabel: t('trials.actionConfirm'),
          'data-cy': 'device-test-action-dialog',
          confirmDataCy: 'device-test-action-confirm',
        }}
        buttonProps={{ size: 'sm', variant: 'secondary' }}
        data-cy="device-test-action"
      />
      <TrialProblem problem={problem} />
      {result && <ActionOutcome result={result} />}
    </div>
  );
}
