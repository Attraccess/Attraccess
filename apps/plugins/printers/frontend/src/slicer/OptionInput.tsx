// One setting of "More options": what the profile says until changed, marked when changed, with a way back.
import { Button } from '@attraccess/plugins-frontend-ui';
import { RotateCcwIcon } from 'lucide-react';
import { isAllowedValue, type SliceOption } from '../../../shared/slicer/options';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { NumberInput } from './NumberInput';

export function OptionInput({
  option,
  profileValue,
  value,
  onChange,
}: {
  option: SliceOption;
  profileValue: string | undefined;
  value: string | number | undefined;
  onChange: (value: string | number | undefined) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const changed = value !== undefined;
  const name = t(`slicer.option.${option.key}`);
  const label = changed ? `${name} · ${t('slicer.more.changed')}` : name;

  return (
    <div className="pr:flex pr:items-end pr:gap-2">
      <div className="pr:min-w-0 pr:flex-1">
        {option.type === 'enum' ? (
          <ChoiceSelect
            label={label}
            value={String(value ?? profileValue ?? '')}
            options={option.values.map((item) => ({ value: item, label: t(`slicer.value.${item}`) }))}
            onChange={(next) => onChange(next)}
          />
        ) : (
          <NumberInput
            refusal={t('slicer.more.outOfRange', {
              min: option.min.toLocaleString(language),
              max: option.max.toLocaleString(language),
            })}
            label={`${label}${option.unit ? ` (${t(`slicer.unit.${option.unit}`)})` : ''} · ${option.min.toLocaleString(language)}–${option.max.toLocaleString(language)}`}
            value={Number(value ?? profileValue ?? option.min)}
            onCommit={(next) => {
              // Outside the printer's limits the value stays as it was.
              if (!isAllowedValue(option, next)) return false;
              onChange(next);
            }}
          />
        )}
      </div>
      {changed && (
        <Button
          isIconOnly
          variant="secondary"
          aria-label={t('slicer.more.reset', { name })}
          onPress={() => onChange(undefined)}
        >
          <RotateCcwIcon className="pr:size-4" />
        </Button>
      )}
    </div>
  );
}
