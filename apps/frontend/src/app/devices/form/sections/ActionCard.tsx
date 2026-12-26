import { useDeviceForm } from '../DeviceFormContext';
import { TextInput } from '../fields/TextInput';
import type { DraftAction, DraftState } from '../model/draft';
import { renamed } from '../model/renamed';
import { replaced, without } from '../model/replaced';
import { ActionTrial } from '../trials/ActionTrial';
import { useFormTranslations } from '../useFormTranslations';
import { ActionInputs } from './ActionInputs';
import { ActionMoreFields } from './ActionMoreFields';
import { ActionSetStates } from './ActionSetStates';
import type { ActionParts } from './itemParts';
import { ItemCard } from './ItemCard';
import { RemoveItem } from './RemoveItem';

interface ActionCardProps<Request> {
  index: number;
  action: DraftAction<Request>;
  siblings: readonly DraftAction<Request>[];
  states: readonly DraftState<unknown>[];
  onChange: (change: (actions: DraftAction<Request>[]) => DraftAction<Request>[]) => void;
  parts: ActionParts<Request>;
}

export function ActionCard<Request>(props: Readonly<ActionCardProps<Request>>) {
  const { index, action, siblings, states, onChange, parts } = props;
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  const { RequestFields } = parts;
  const path = `actions.${index}`;
  const title = action.name || t('unnamed');
  const set = (patch: Partial<DraftAction<Request>>) => onChange((all) => replaced(all, { ...action, ...patch }));

  return (
    <ItemCard
      path={path}
      title={title}
      startsOpen={action.name === ''}
      aside={
        <RemoveItem
          label={t('actions.remove', { name: title })}
          title={t('actions.removeTitle', { name: title })}
          isSaved={action.isSaved}
          uses={{ action: action.key }}
          onRemove={() => {
            clearIssues();
            onChange((all) => without(all, action.uid));
          }}
        />
      }
    >
      <TextInput
        path={`${path}.name`}
        label={t('actions.name')}
        description={t('actions.nameHint')}
        value={action.name}
        onChange={(name) => set(renamed(action, name, siblings, 'action'))}
      />
      <RequestFields
        path={`${path}.request`}
        request={action.request}
        inputs={action.arguments}
        onChange={(request) => set({ request })}
      />
      <ActionInputs path={`${path}.arguments`} action={action} parts={parts} onChange={set} />
      <ActionSetStates path={`${path}.sets`} action={action} siblings={siblings} states={states} onChange={set} />
      <ActionMoreFields path={path} action={action} parts={parts} onChange={set} />
      <ActionTrial action={action} />
    </ItemCard>
  );
}
