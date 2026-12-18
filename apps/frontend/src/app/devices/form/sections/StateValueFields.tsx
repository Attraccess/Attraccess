import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import type { DraftState } from '../model/draft';
import { newStateOption } from '../model/newItems';
import type { SuggestionSource } from '../samples/suggestions';
import { useFormTranslations } from '../useFormTranslations';
import { ChoicesEditor } from './ChoicesEditor';

const TYPES = ['boolean', 'number', 'enum', 'text', 'datetime'] as const;

interface StateValueFieldsProps<Source> {
  path: string;
  state: DraftState<Source>;
  /** What the texts of the device are suggested from; left out where nothing is heard. */
  valueSource: SuggestionSource | undefined;
  onChange: (patch: Partial<DraftState<Source>>) => void;
}

/** What the text of the device means: an on or off, a number with a unit, one of several choices. */
export function StateValueFields<Source>(props: Readonly<StateValueFieldsProps<Source>>) {
  const { path, state, valueSource, onChange } = props;
  const { t } = useFormTranslations();
  const { type, unit, cumulative, options } = state;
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
          textSource={valueSource}
          withText={(option, match) => ({ ...option, match })}
          onChange={(next) => onChange({ options: next })}
        />
      )}
    </>
  );
}
