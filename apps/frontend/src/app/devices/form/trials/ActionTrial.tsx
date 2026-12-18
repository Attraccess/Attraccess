import { useState } from 'react';
import type { DraftAction } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { ActionRun } from './ActionRun';
import { TrialInput } from './TrialInput';
import { argumentsOf, type TrialValue } from './trialValues';

/** Runs an action for real, after asking: something may start moving. */
export function ActionTrial({ action }: Readonly<{ action: DraftAction<unknown> }>) {
  const { t } = useFormTranslations();
  const [entered, setEntered] = useState<Record<string, TrialValue>>({});
  const inputs = argumentsOf(action.arguments, entered);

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
      <ActionRun action={action} inputs={inputs} />
    </div>
  );
}
