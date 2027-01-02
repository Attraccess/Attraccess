// One of "All settings": what the profile says until changed, marked when changed, with a way back.
import { useRef } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { RotateCcwIcon } from 'lucide-react';
import { isAllowedValue, type SliceOption } from '../../../shared/slicer/options';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { NumberInput } from './NumberInput';

/** The name of a setting and, below it, whether it was changed and what it can be. */
function OptionLabel({ name, isChanged, range }: { name: string; isChanged: boolean; range?: string }) {
  const { t } = usePrinterTranslations();
  return (
    <span className="pr:flex pr:min-w-0 pr:flex-col">
      <span className="pr:wrap-anywhere">{name}</span>
      {(isChanged || range) && (
        <span className="pr:flex pr:flex-wrap pr:gap-x-2 pr:text-xs pr:font-normal pr:text-muted">
          {isChanged && <span className="pr:font-medium pr:text-accent">{t('slicer.more.changed')}</span>}
          {range}
        </span>
      )}
    </span>
  );
}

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
  const field = useRef<HTMLDivElement>(null);
  const isChanged = value !== undefined;
  const name = t(`slicer.option.${option.key}`);

  const reset = () => {
    onChange(undefined);
    // The button goes away with the change.
    field.current?.querySelector<HTMLElement>(option.type === 'enum' ? 'button' : 'input')?.focus();
  };

  const input = () => {
    if (option.type === 'enum')
      return (
        <ChoiceSelect
          isRow
          label={<OptionLabel name={name} isChanged={isChanged} />}
          value={String(value ?? profileValue ?? '')}
          options={option.values.map((item) => ({ value: item, label: t(`slicer.value.${item}`) }))}
          onChange={onChange}
        />
      );
    const [min, max] = [option.min, option.max].map((limit) => limit.toLocaleString(language));
    const unit = option.unit ? ` (${t(`slicer.unit.${option.unit}`)})` : '';
    // A profile may ask for more than the printer does, as for the travel speed: shown is what the printer then does.
    const standard =
      profileValue === undefined ? option.min : Math.min(Math.max(Number(profileValue), option.min), option.max);
    return (
      <NumberInput
        isRow
        refusal={t(option.type === 'number' ? 'slicer.more.outOfRange' : 'slicer.more.outOfRangeWhole', { min, max })}
        label={name}
        shownLabel={<OptionLabel name={name + unit} isChanged={isChanged} range={`${min}–${max}`} />}
        value={Number(value ?? standard)}
        onCommit={(next) => {
          // Outside the printer's limits the value stays as it was.
          if (!isAllowedValue(option, next)) return false;
          onChange(next);
        }}
      />
    );
  };

  return (
    <div className="pr:flex pr:items-center pr:gap-1">
      <div ref={field} className="pr:min-w-0 pr:flex-1">
        {input()}
      </div>
      {/* Its room is kept, so all fields end at one line. */}
      <div className="pr:w-8 pr:shrink-0">
        {isChanged && (
          <Button isIconOnly size="sm" variant="ghost" aria-label={t('slicer.more.reset', { name })} onPress={reset}>
            <RotateCcwIcon className="pr:size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
