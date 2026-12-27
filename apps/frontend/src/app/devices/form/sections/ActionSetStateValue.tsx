import { NumberInput } from '../fields/NumberInput';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import type { DraftArgument, DraftSetState, DraftState } from '../model/draft';
import { canBeEmpty } from '../model/setStates';
import { useFormTranslations } from '../useFormTranslations';

type Value = Pick<DraftSetState, 'inputUid' | 'choiceUid' | 'value'>;
const NOTHING: Value = { inputUid: null, choiceUid: null, value: null };
const FIXED = 'fixed';

interface ActionSetStateValueProps {
  path: string;
  entry: DraftSetState;
  /** Undefined for a state the device does not report. */
  state: DraftState<unknown> | undefined;
  inputs: readonly DraftArgument[];
  /** Another choice in the dropdown. */
  onChoose: (entry: DraftSetState) => void;
  /** The fixed value was typed. */
  onChange: (entry: DraftSetState) => void;
}

/** What a state becomes: on or off, one of its choices, always the same value, or what the flow passes. */
export function ActionSetStateValue(props: Readonly<ActionSetStateValueProps>) {
  const { path, entry, state, inputs, onChoose, onChange } = props;
  const { t } = useFormTranslations();
  const { value, inputUid, choiceUid } = entry;
  const type = state?.type ?? 'boolean';
  const isFixedType = type === 'number' || type === 'text' || type === 'datetime';
  // One nobody can choose here, such as a number for a state the device does not report, stays as it was saved.
  const isKept = !isFixedType && value !== null && (typeof value !== 'boolean' || type === 'enum');

  const onOff = (on: boolean) => t(on ? 'sets.on' : 'sets.off');
  const input = inputs.find(({ uid }) => uid === inputUid);

  const choices: { key: string; label: string; value: Value }[] = [
    ...(type === 'boolean'
      ? [true, false].map((on) => ({
          key: String(on),
          label: onOff(on),
          value: { ...NOTHING, value: on },
        }))
      : []),
    ...(type === 'enum' ? (state?.options ?? []) : []).map(({ uid, name, match }) => ({
      key: uid,
      label: name || match,
      value: { ...NOTHING, choiceUid: uid },
    })),
    ...(isFixedType ? [{ key: FIXED, label: t('sets.fixed'), value: NOTHING }] : []),
    ...(isKept
      ? [
          {
            key: FIXED,
            label: typeof value === 'boolean' ? onOff(value) : String(value),
            value: { ...NOTHING, value },
          },
        ]
      : []),
    ...inputs.map(({ uid, name, key }) => ({
      key: uid,
      label: t('sets.fromInput', { name: name || key }),
      value: { ...NOTHING, inputUid: uid },
    })),
  ];
  const chosen = inputUid ?? choiceUid ?? (isFixedType || isKept ? FIXED : value === null ? undefined : String(value));
  const field = { path, label: t('sets.fixedValue') };
  const isFixed = isFixedType && chosen === FIXED;

  return (
    <>
      <SelectInput
        path={isFixed ? `${path}.from` : path}
        label={t('sets.becomes')}
        description={input && canBeEmpty(input) ? t('sets.inputMayBeEmpty') : undefined}
        value={choices.find(({ key }) => key === chosen)?.key}
        items={choices.map(({ key, label }) => ({ key, label }))}
        onChange={(key) => onChoose({ ...entry, ...choices.find((choice) => choice.key === key)?.value })}
      />
      {isFixed && type === 'number' && (
        <NumberInput
          {...field}
          value={typeof value === 'number' ? value : null}
          onChange={(next) => onChange({ ...entry, value: next })}
        />
      )}
      {isFixed && type !== 'number' && (
        <TextInput
          {...field}
          value={typeof value === 'string' ? value : ''}
          onChange={(next) => onChange({ ...entry, value: next === '' ? null : next })}
        />
      )}
    </>
  );
}
