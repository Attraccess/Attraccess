import { Input, Label, TextField } from '@heroui/react';
import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './de.json';
import en from './en.json';

/** When people of a resource group need retraining; `null` switches a trigger off. */
export interface RetrainingRule {
  retrainingMaxAgeDays: number | null;
  retrainingMaxInactivityDays: number | null;
  retrainingBlocksAccess: boolean;
}

export const NO_RETRAINING_RULE: RetrainingRule = {
  retrainingMaxAgeDays: null,
  retrainingMaxInactivityDays: null,
  retrainingBlocksAccess: false,
};

interface Props {
  value: RetrainingRule;
  onChange: (value: RetrainingRule) => void;
}

const parseDays = (text: string) => (text.trim() === '' ? null : Math.max(0, Math.floor(Number(text))));

export function RetrainingRuleFields({ value, onChange }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });

  return (
    <>
      <span className="text-tiny text-default-400">{t('description')}</span>

      <TextField
        value={value.retrainingMaxAgeDays == null ? '' : String(value.retrainingMaxAgeDays)}
        onChange={(text) => onChange({ ...value, retrainingMaxAgeDays: parseDays(text) })}
        data-cy="resource-group-retraining-max-age-input"
      >
        <Label>{t('maxAgeDays.label')}</Label>
        <Input type="number" min={0} placeholder={t('disabledPlaceholder')} />
      </TextField>

      <TextField
        value={value.retrainingMaxInactivityDays == null ? '' : String(value.retrainingMaxInactivityDays)}
        onChange={(text) => onChange({ ...value, retrainingMaxInactivityDays: parseDays(text) })}
        data-cy="resource-group-retraining-max-inactivity-input"
      >
        <Label>{t('maxInactivityDays.label')}</Label>
        <Input type="number" min={0} placeholder={t('disabledPlaceholder')} />
      </TextField>

      <LabeledSwitch
        isSelected={value.retrainingBlocksAccess}
        onChange={(retrainingBlocksAccess) => onChange({ ...value, retrainingBlocksAccess })}
        data-cy="resource-group-retraining-blocks-access-switch"
      >
        <span className="text-small">{t('blocksAccess.label')}</span>
      </LabeledSwitch>
    </>
  );
}
