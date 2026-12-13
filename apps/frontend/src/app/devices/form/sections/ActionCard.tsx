import { useDeviceForm } from '../DeviceFormContext';
import { TextInput } from '../fields/TextInput';
import type { DraftAction } from '../model/draft';
import { renamed } from '../model/renamed';
import { replaced, without } from '../model/replaced';
import { ActionTrial } from '../trials/ActionTrial';
import { useFormTranslations } from '../useFormTranslations';
import { ActionInputs } from './ActionInputs';
import { ActionMoreFields } from './ActionMoreFields';
import { ActionRequestFields } from './ActionRequestFields';
import { ItemCard } from './ItemCard';
import { RemoveItem } from './RemoveItem';

export function ActionCard({ index, action }: Readonly<{ index: number; action: DraftAction }>) {
  const { t } = useFormTranslations();
  const { draft, change, clearIssues } = useDeviceForm();
  const path = `actions.${index}`;
  const title = action.name || t('unnamed');
  const set = (patch: Partial<DraftAction>) =>
    change((all) => ({ ...all, actions: replaced(all.actions, { ...action, ...patch }) }));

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
            change((all) => ({ ...all, actions: without(all.actions, action.uid) }));
          }}
        />
      }
    >
      <TextInput
        path={`${path}.name`}
        label={t('actions.name')}
        description={t('actions.nameHint')}
        value={action.name}
        onChange={(name) => set(renamed(action, name, draft.actions, 'action'))}
      />
      <ActionRequestFields
        path={`${path}.request`}
        request={action.request}
        inputs={action.arguments}
        onChange={(request) => set({ request })}
      />
      <ActionInputs path={`${path}.arguments`} action={action} onChange={set} />
      <ActionMoreFields path={path} action={action} onChange={set} />
      <ActionTrial action={action} />
    </ItemCard>
  );
}
