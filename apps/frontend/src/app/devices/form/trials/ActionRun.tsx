import { useState } from 'react';
import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftAction } from '../model/draft';
import { useDeviceKindApi } from '../useDeviceKindApi';
import { useFormTranslations } from '../useFormTranslations';
import { ActionOutcome } from './ActionOutcome';
import { TrialProblem } from './TrialProblem';
import { useTrial } from './useTrial';

interface ActionRunProps {
  action: DraftAction;
  /** The values it is tried out with. */
  inputs: Record<string, unknown>;
}

/** The button that runs an action for real, and how that went. */
export function ActionRun({ action, inputs }: Readonly<ActionRunProps>) {
  const { t } = useFormTranslations();
  const { draft, kind } = useDeviceForm();
  const { mutateAsync } = useDeviceKindApi(kind).testAction;
  const { start, result, problem, isPending } = useTrial((device) =>
    mutateAsync({
      // The button above asked first, so a guarded (lock) action counts as confirmed.
      body: {
        ...device,
        actionKey: action.key,
        arguments: inputs,
        deviceName: draft.name.trim() || undefined,
        confirmed: true,
      },
    }),
  );
  // A result only counts for what was tested. The button waits for it anyway, so no action runs twice at once.
  const current = JSON.stringify([action, inputs]);
  const [tested, setTested] = useState(current);
  const run = () => {
    setTested(current);
    void start();
  };

  return (
    <>
      <ConfirmableButton
        label={t('trials.action')}
        status="warning"
        // The dialog closes at once: how it went is shown below the button.
        onConfirm={run}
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
      {tested === current && <TrialProblem problem={problem} />}
      {tested === current && result && <ActionOutcome result={result} />}
    </>
  );
}
