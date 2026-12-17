import { useDeviceForm } from '../DeviceFormContext';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import { TextInput } from '../fields/TextInput';
import type { DraftState } from '../model/draft';
import { renamed } from '../model/renamed';
import { replaced, without } from '../model/replaced';
import { stateTopic } from '../samples/stateTopic';
import { usePathSuggestions } from '../samples/usePathSuggestions';
import { StateTrial } from '../trials/StateTrial';
import { useFormTranslations } from '../useFormTranslations';
import { ItemCard } from './ItemCard';
import { RemoveItem } from './RemoveItem';
import { StateMoreFields } from './StateMoreFields';
import { StateSourceFields } from './StateSourceFields';
import { StateValueFields } from './StateValueFields';

export function StateCard({ index, state }: Readonly<{ index: number; state: DraftState }>) {
  const { t } = useFormTranslations();
  const { draft, change, clearIssues } = useDeviceForm();
  const path = `states.${index}`;
  const paths = usePathSuggestions(state.source.connectionId, stateTopic(state));
  const title = state.name || t('unnamed');
  const set = (patch: Partial<DraftState>) =>
    change((all) => ({ ...all, states: replaced(all.states, { ...state, ...patch }) }));

  return (
    <ItemCard
      path={path}
      title={title}
      startsOpen={state.name === ''}
      aside={
        <RemoveItem
          label={t('states.remove', { name: title })}
          title={t('states.removeTitle', { name: title })}
          isSaved={state.isSaved}
          uses={{ state: state.key }}
          onRemove={() => {
            clearIssues();
            change((all) => ({ ...all, states: without(all.states, state.uid) }));
          }}
        />
      }
    >
      <TextInput
        path={`${path}.name`}
        label={t('states.name')}
        description={t('states.nameHint')}
        value={state.name}
        onChange={(name) => set(renamed(state, name, draft.states, 'state'))}
      />
      <StateSourceFields path={`${path}.source`} source={state.source} onChange={(source) => set({ source })} />
      <SuggestingTextInput
        path={`${path}.path`}
        label={t('states.valuePath')}
        suggestions={paths}
        description={t('states.valuePathHint')}
        value={state.path}
        onChange={(valuePath) => set({ path: valuePath })}
      />
      <StateValueFields path={path} state={state} onChange={set} />
      <StateMoreFields path={path} state={state} onChange={set} />
      {/* A result only counts for what was tested. */}
      <StateTrial key={JSON.stringify(state)} state={state} />
    </ItemCard>
  );
}
