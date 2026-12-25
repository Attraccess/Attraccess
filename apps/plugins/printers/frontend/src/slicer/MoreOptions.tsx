// The settings for people who know what they do, grouped and closed until asked for.
import { Accordion } from '@heroui/react';
import { limitsOf, OPTION_GROUPS, SLICE_OPTIONS } from '../../../shared/slicer/options';
import type { SliceChoices, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { OptionInput } from './OptionInput';

export function MoreOptions({
  context,
  choices,
  onChange,
}: {
  context: SlicerContext;
  choices: SliceChoices;
  onChange: (choices: SliceChoices) => void;
}) {
  const { t } = usePrinterTranslations();
  const defaults = context.defaults[choices.quality] ?? {};
  const set = (key: string, value: string | number | undefined) => {
    const advanced = { ...choices.advanced };
    if (value === undefined) delete advanced[key];
    else advanced[key] = value;
    onChange({ ...choices, advanced });
  };
  const count = Object.keys(choices.advanced).length;

  return (
    <div className="pr:flex pr:flex-col pr:gap-1">
      <span className="pr:text-sm pr:font-medium">
        {count ? t('slicer.more.titleChanged', { number: count }) : t('slicer.more.title')}
      </span>
      <Accordion allowsMultipleExpanded>
        {OPTION_GROUPS.map((group) => (
          <Accordion.Item key={group} id={group}>
            <Accordion.Heading>
              <Accordion.Trigger>
                {t(`slicer.group.${group}`)}
                <Accordion.Indicator />
              </Accordion.Trigger>
            </Accordion.Heading>
            <Accordion.Panel>
              <Accordion.Body>
                <div className="pr:flex pr:flex-col pr:gap-3">
                  {SLICE_OPTIONS.filter((option) => option.group === group).map((option) => (
                    <OptionInput
                      key={option.key}
                      option={limitsOf(option, context.limits)}
                      profileValue={defaults[option.key]}
                      value={choices.advanced[option.key]}
                      onChange={(value) => set(option.key, value)}
                    />
                  ))}
                </div>
              </Accordion.Body>
            </Accordion.Panel>
          </Accordion.Item>
        ))}
      </Accordion>
    </div>
  );
}
