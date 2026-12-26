import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { KeyInput } from '../fields/KeyInput';
import { MoreSettings } from '../fields/MoreSettings';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import type { DraftArgument } from '../model/draft';
import { newChoice } from '../model/newItems';
import { renamed } from '../model/renamed';
import { useFormTranslations } from '../useFormTranslations';
import { ActionInputDefault } from './ActionInputDefault';
import { ActionInputRange } from './ActionInputRange';
import { ChoicesEditor } from './ChoicesEditor';
import { ItemCard } from './ItemCard';
import { RemoveItem } from './RemoveItem';

const TYPES = ['text', 'number', 'boolean', 'choice', 'color', 'duration'] as const;

interface ActionInputCardProps {
  path: string;
  input: DraftArgument;
  siblings: readonly DraftArgument[];
  actionKey: string;
  onChange: (input: DraftArgument) => void;
  /** The name or key field was left: what was typed is complete. */
  onKeyFieldLeft: () => void;
  onRemove: () => void;
}

export function ActionInputCard(props: Readonly<ActionInputCardProps>) {
  const { path, input, siblings, actionKey, onChange, onKeyFieldLeft, onRemove } = props;
  const { t } = useFormTranslations();
  const { name, type } = input;
  const title = name || t('unnamed');
  const set = (patch: Partial<DraftArgument>) => onChange({ ...input, ...patch });

  return (
    <ItemCard
      path={path}
      title={title}
      startsOpen={name === ''}
      aside={
        <RemoveItem
          label={t('inputs.remove', { name: title })}
          title={t('inputs.removeTitle', { name: title })}
          isSaved={input.isSaved}
          uses={{ action: actionKey }}
          onRemove={onRemove}
        />
      }
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <TextInput
          path={`${path}.name`}
          label={t('inputs.name')}
          value={name}
          onChange={(next) => onChange(renamed(input, next, siblings, 'value'))}
          onBlur={onKeyFieldLeft}
        />
        <SelectInput
          path={`${path}.type`}
          label={t('inputs.type')}
          value={type}
          items={TYPES.map((key) => ({ key, label: t(`inputs.types.${key}`) }))}
          // A preset of another kind would only be in the way.
          onChange={(next) => set({ type: next, textDefault: '', numberDefault: null, booleanDefault: null })}
        />
      </div>
      {type === 'choice' && (
        <ChoicesEditor
          path={`${path}.options`}
          choices={input.options}
          newChoice={newChoice}
          textLabel={t('choices.sentText')}
          textOf={({ value }) => value}
          withText={(choice, value) => ({ ...choice, value })}
          onChange={(options) => set({ options })}
        />
      )}
      <LabeledSwitch isSelected={input.required} onChange={(required) => set({ required })}>
        {t('inputs.required')}
      </LabeledSwitch>
      <MoreSettings paths={['key', 'min', 'max', 'step', 'unit', 'default'].map((field) => `${path}.${field}`)}>
        {type === 'text' && (
          <LabeledSwitch isSelected={input.multiline} onChange={(multiline) => set({ multiline })}>
            {t('inputs.multiline')}
          </LabeledSwitch>
        )}
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <ActionInputDefault path={`${path}.default`} input={input} onChange={set} />
          <ActionInputRange path={path} input={input} onChange={set} />
          <KeyInput path={`${path}.key`} item={input} onChange={set} onBlur={onKeyFieldLeft} />
        </div>
      </MoreSettings>
    </ItemCard>
  );
}
