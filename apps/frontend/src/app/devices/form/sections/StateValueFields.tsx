import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import type { DraftState } from '../model/draft';
import { newStateOption } from '../model/newItems';
import { stateTopic } from '../samples/stateTopic';
import { useValueSuggestions } from '../samples/useValueSuggestions';
import { useFormTranslations } from '../useFormTranslations';
import { ChoicesEditor } from './ChoicesEditor';

const TYPES = ['boolean', 'number', 'enum', 'text', 'datetime'] as const;

interface StateValueFieldsProps {
  path: string;
  state: DraftState;
  onChange: (patch: Partial<DraftState>) => void;
}

/** What the text of the device means: an on or off, a number with a unit, one of several choices. */
export function StateValueFields({ path, state, onChange }: Readonly<StateValueFieldsProps>) {
  const { t } = useFormTranslations();
  const { type, unit, cumulative, options } = state;
  const values = useValueSuggestions(state.source.connectionId, stateTopic(state), state.path);
  return (
    <>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <SelectInput
          path={`${path}.type`}
          label={t('states.type')}
          value={type}
          items={TYPES.map((key) => ({ key, label: t(`states.types.${key}`) }))}
          onChange={(next) => onChange({ type: next })}
        />
        {type === 'number' && (
          <TextInput
            path={`${path}.unit`}
            label={t('states.unit')}
            value={unit}
            onChange={(next) => onChange({ unit: next })}
          />
        )}
      </div>
      {type === 'number' && (
        <LabeledSwitch isSelected={cumulative} onChange={(next) => onChange({ cumulative: next })}>
          {t('states.cumulative')}
        </LabeledSwitch>
      )}
      {type === 'enum' && (
        <ChoicesEditor
          path={`${path}.options`}
          choices={options}
          newChoice={newStateOption}
          textLabel={t('choices.deviceText')}
          textOf={({ match }) => match}
          textSuggestions={values}
          withText={(option, match) => ({ ...option, match })}
          onChange={(next) => onChange({ options: next })}
        />
      )}
    </>
  );
}
