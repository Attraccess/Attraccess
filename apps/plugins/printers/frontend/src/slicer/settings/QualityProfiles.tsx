// The printing profiles behind Fine, Standard and Fast, for one nozzle.
import { useState } from 'react';
import { Disclosure } from '@heroui/react';
import { profileKey, QUALITIES, type ProfileRef, type Quality } from '../../../../shared/slicer/types';
import { usePrinterTranslations } from '../../i18n';
import { SearchSelect } from '../../shared/SearchSelect';
import type { MachineOptions } from '../slicerApi';

export function QualityProfiles({
  title,
  options,
  chosen,
  onChange,
}: {
  title: string;
  options: MachineOptions;
  chosen: Partial<Record<Quality, ProfileRef>>;
  onChange: (chosen: Partial<Record<Quality, ProfileRef>>) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const isGone = (ref: ProfileRef | undefined) =>
    !!ref && !options.processes.some(({ key }) => key === profileKey(ref));
  const [isOpen, setOpen] = useState(() => QUALITIES.some((quality) => isGone(chosen[quality])));
  const items = options.processes.map(({ key, name, layerHeight }) => ({
    value: key,
    label: name,
    hint:
      layerHeight === null ? undefined : t('slicer.choices.layer', { height: layerHeight.toLocaleString(language) }),
  }));
  return (
    <Disclosure isExpanded={isOpen} onExpandedChange={setOpen}>
      <Disclosure.Heading>
        <Disclosure.Trigger className="pr:flex pr:w-full pr:items-center pr:justify-between pr:gap-2 pr:text-left pr:text-sm pr:font-medium">
          {title}
          <Disclosure.Indicator />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="pr:flex pr:flex-col pr:gap-3 pr:pt-3">
          {QUALITIES.map((quality) => {
            const ref = chosen[quality];
            return (
              <SearchSelect
                key={quality}
                label={t(`slicer.setup.process.${quality}`)}
                value={ref ? profileKey(ref) : null}
                options={items}
                onChange={(key) =>
                  onChange({ ...chosen, [quality]: options.processes.find((item) => item.key === key)?.ref })
                }
                placeholder={t(isGone(ref) ? 'slicer.setup.gone' : 'slicer.choices.choose')}
                dataCy={`printers-slicing-${quality}`}
              />
            );
          })}
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}
