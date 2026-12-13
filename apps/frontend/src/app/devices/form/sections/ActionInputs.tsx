import { Button } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftAction } from '../model/draft';
import { newArgument } from '../model/newItems';
import { without } from '../model/replaced';
import { withArgument } from '../model/withArgument';
import { useFormTranslations } from '../useFormTranslations';
import { ActionInputCard } from './ActionInputCard';

interface ActionInputsProps {
  path: string;
  action: DraftAction;
  onChange: (patch: Partial<DraftAction>) => void;
}

/** The values a flow passes to an action. */
export function ActionInputs({ path, action, onChange }: Readonly<ActionInputsProps>) {
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  const inputs = action.arguments;
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium">{t('actions.inputs')}</legend>
      <p className="text-xs text-muted">{t('actions.inputsIntro')}</p>
      {inputs.map((input, index) => (
        <ActionInputCard
          key={input.uid}
          path={`${path}.${index}`}
          input={input}
          siblings={inputs}
          actionKey={action.key}
          onChange={(next) => onChange(withArgument(action, next))}
          onRemove={() => {
            clearIssues();
            onChange({ arguments: without(inputs, input.uid) });
          }}
        />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => onChange({ arguments: [...inputs, newArgument(inputs)] })}
      >
        <PlusIcon className="size-4" />
        {t('actions.addInput')}
      </Button>
    </fieldset>
  );
}
