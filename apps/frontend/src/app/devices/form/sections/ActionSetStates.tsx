import { isSwitchAction } from '@attraccess/application-models';
import { Button } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftAction, DraftSetState, DraftState } from '../model/draft';
import { replaced, without } from '../model/replaced';
import { newSetState } from '../model/setStates';
import { useFormTranslations } from '../useFormTranslations';
import { ActionSetStateRow } from './ActionSetStateRow';

interface ActionSetStatesProps<Request> {
  path: string;
  action: DraftAction<Request>;
  siblings: readonly DraftAction<Request>[];
  states: readonly DraftState<unknown>[];
  onChange: (patch: Pick<DraftAction<Request>, 'sets'>) => void;
}

/** Which states stay after the action, so Attraccess can restore them when the device was away. */
export function ActionSetStates<Request>(props: Readonly<ActionSetStatesProps<Request>>) {
  const { path, action, siblings, states, onChange } = props;
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  const { sets } = action;
  const change = (next: DraftSetState[]) => onChange({ sets: next });
  return (
    <fieldset className="flex flex-col gap-3" data-cy={`device-field-${path}`}>
      <legend className="mb-1 text-sm font-medium">{t('sets.title')}</legend>
      <p className="text-xs text-muted">{t('sets.intro')}</p>
      {sets.length === 0 && isSwitchAction(action.key, siblings) && <p className="text-xs">{t('sets.knownSwitch')}</p>}
      {sets.map((entry, index) => (
        <ActionSetStateRow
          key={entry.uid}
          path={`${path}.${index}`}
          entry={entry}
          states={states}
          inputs={action.arguments}
          onChange={(next) => change(replaced(sets, next))}
          onRemove={() => {
            clearIssues();
            change(without(sets, entry.uid));
          }}
        />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => change([...sets, newSetState(states, sets)])}
        data-cy={`device-add-${path}`}
      >
        <PlusIcon className="size-4" />
        {t('sets.add')}
      </Button>
    </fieldset>
  );
}
