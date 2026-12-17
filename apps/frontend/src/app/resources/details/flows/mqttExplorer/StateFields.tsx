import { Input, Label, TextField } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../../../../components/select';
import type { PayloadValue, ValueType } from '../../../../mqtt/explorer/payloadValues';
import de from './de.json';
import en from './en.json';

const TYPES: readonly ValueType[] = ['boolean', 'number', 'text'];

interface Props {
  values: readonly PayloadValue[];
  valueIndex: number;
  onValueIndexChange: (index: number) => void;
  type: ValueType;
  onTypeChange: (type: ValueType) => void;
  unit: string;
  onUnitChange: (unit: string) => void;
}

/** Which value of the message is the state, and what kind of value it is. */
export function StateFields(props: Readonly<Props>) {
  const { values, valueIndex, onValueIndexChange, type, onTypeChange, unit, onUnitChange } = props;
  const { t } = useTranslations({ en, de });
  return (
    <>
      {values.length > 1 && (
        <Select
          label={t('useTopic.value')}
          value={String(valueIndex)}
          onChange={(key) => onValueIndexChange(Number(key))}
          items={values.map(({ path, sample }, index) => ({
            key: String(index),
            label: path === null ? t('useTopic.wholeMessage') : `${path}: ${sample.slice(0, 40)}`,
          }))}
          data-cy="use-topic-value"
        />
      )}
      <Select
        label={t('useTopic.type')}
        value={type}
        onChange={(key) => onTypeChange(key as ValueType)}
        items={TYPES.map((key) => ({ key, label: t(`useTopic.types.${key}`) }))}
        data-cy="use-topic-type"
      />
      {type === 'number' && (
        <TextField value={unit} onChange={onUnitChange} maxLength={40} fullWidth>
          <Label>{t('useTopic.unit')}</Label>
          <Input />
        </TextField>
      )}
    </>
  );
}
