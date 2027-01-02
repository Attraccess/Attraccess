import { Button } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftAction } from '../model/draft';
import { newArgument } from '../model/newItems';
import { withArgument, withoutArgument, withPlacedKeys } from '../model/withArgument';
import { useFormTranslations } from '../useFormTranslations';
import { ActionInputCard } from './ActionInputCard';
import type { ActionParts } from './itemParts';

interface ActionInputsProps<Request> {
  path: string;
  action: DraftAction<Request>;
  parts: Pick<ActionParts<Request>, 'rewritten' | 'inputsIntro'>;
  onChange: (patch: Partial<DraftAction<Request>>) => void;
}

/** The values a flow passes to an action. */
export function ActionInputs<Request>({ path, action, parts, onChange }: Readonly<ActionInputsProps<Request>>) {
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  const inputs = action.arguments;
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium">{t('actions.inputs')}</legend>
      <p className="text-xs text-muted">{t(parts.inputsIntro)}</p>
      {inputs.map((input, index) => (
        <ActionInputCard
          key={input.uid}
          path={`${path}.${index}`}
          input={input}
          siblings={inputs}
          actionKey={action.key}
          onChange={(next) => onChange(withArgument(action, next))}
          onKeyFieldLeft={() => {
            const placed = withPlacedKeys(action, parts.rewritten);
            // Leaving a field without a change must not count as one.
            if (placed !== action) onChange(placed);
          }}
          onRemove={() => {
            clearIssues();
            onChange(withoutArgument(action, input.uid, parts.rewritten));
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
