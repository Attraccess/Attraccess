// The settings for people who know what they do, grouped and closed until asked for.
import { Accordion } from '@heroui/react';
import { colorUses, slotPicker } from '../../../shared/slicer/colors';
import { materialFor, nozzleLimit, shownDefaults } from '../../../shared/slicer/materials';
import { limitsOf, OPTION_GROUPS, SLICE_OPTIONS } from '../../../shared/slicer/options';
import type { MeshInfo, PlateObject, SliceChoices, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { OptionInput } from './OptionInput';

export function MoreOptions({
  context,
  objects,
  meshes,
  choices,
  onChange,
}: {
  context: SlicerContext;
  objects: PlateObject[];
  meshes: MeshInfo[];
  choices: SliceChoices;
  onChange: (choices: SliceChoices) => void;
}) {
  const { t } = usePrinterTranslations();
  // The materials a slice of this plate uses, as the server picks them: their temperatures and limits apply.
  const meshOf = (id: string) => meshes.find((mesh) => mesh.id === id);
  const pick = slotPicker(objects, meshOf, context.slots);
  const types = context.slots.length
    ? colorUses(objects, meshOf).map(({ chosen, color }) => {
        const slot = context.slots.find((item) => item.slot === pick(chosen, color));
        return slot?.type ?? null;
      })
    : [choices.material ? null : (context.spool?.type ?? null)];
  const used = types
    .map((type) => materialFor(type, choices.material, context.materials))
    .map((name) => context.materials.find((material) => material.name === name)?.profile);
  const defaults = shownDefaults(context.defaults[choices.quality] ?? {}, choices, used[0]);
  const limits = {
    ...context.limits,
    maxNozzleTemperature: nozzleLimit(used) ?? context.limits.maxNozzleTemperature,
  };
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
                      option={limitsOf(option, limits)}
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
