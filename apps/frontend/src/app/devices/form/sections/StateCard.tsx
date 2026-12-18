import { useDeviceForm } from '../DeviceFormContext';
import { MaybeSuggestingTextInput } from '../fields/MaybeSuggestingTextInput';
import { TextInput } from '../fields/TextInput';
import type { DraftState } from '../model/draft';
import { renamed } from '../model/renamed';
import { replaced, without } from '../model/replaced';
import { StateTrial } from '../trials/StateTrial';
import { useFormTranslations } from '../useFormTranslations';
import type { StateParts } from './itemParts';
import { ItemCard } from './ItemCard';
import { RemoveItem } from './RemoveItem';
import { StateMoreFields } from './StateMoreFields';
import { StateValueFields } from './StateValueFields';

interface StateCardProps<Source> {
  index: number;
  state: DraftState<Source>;
  siblings: readonly DraftState<Source>[];
  onChange: (change: (states: DraftState<Source>[]) => DraftState<Source>[]) => void;
  parts: StateParts<Source>;
}

export function StateCard<Source>({ index, state, siblings, onChange, parts }: Readonly<StateCardProps<Source>>) {
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  const { SourceFields } = parts;
  const path = `states.${index}`;
  const title = state.name || t('unnamed');
  const set = (patch: Partial<DraftState<Source>>) => onChange((all) => replaced(all, { ...state, ...patch }));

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
            onChange((all) => without(all, state.uid));
          }}
        />
      }
    >
      <TextInput
        path={`${path}.name`}
        label={t('states.name')}
        description={t('states.nameHint')}
        value={state.name}
        onChange={(name) => set(renamed(state, name, siblings, 'state'))}
      />
      <SourceFields path={`${path}.source`} source={state.source} onChange={(source) => set({ source })} />
      <MaybeSuggestingTextInput
        path={`${path}.path`}
        label={t('states.valuePath')}
        source={parts.pathSource?.(state)}
        description={t('states.valuePathHint')}
        value={state.path}
        onChange={(valuePath) => set({ path: valuePath })}
      />
      <StateValueFields path={path} state={state} valueSource={parts.valueSource?.(state)} onChange={set} />
      <StateMoreFields path={path} state={state} parts={parts} onChange={set} />
      {/* A result only counts for what was tested. */}
      <StateTrial key={JSON.stringify(state)} state={state} waitsForMessage={parts.waitsForMessage} />
    </ItemCard>
  );
}
