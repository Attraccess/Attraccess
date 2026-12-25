// Which loaded material each colour of an object prints in, preselected by likeness.
import { autoSlot } from '../../../shared/slicer/colors';
import type { MeshInfo, PlateObject, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';

export function ColorChoices({
  slots,
  object,
  mesh,
  onChange,
}: {
  slots: SlicerContext['slots'];
  object: PlateObject;
  mesh: MeshInfo;
  onChange: (object: PlateObject) => void;
}) {
  const { t } = usePrinterTranslations();
  const options = slots.map((slot) => ({
    value: String(slot.slot),
    label: [slot.name, slot.type].filter(Boolean).join(' · '),
    color: slot.color,
  }));
  const chosen = (slot: number | null, color: string | null) =>
    String(slot !== null && slots.some((item) => item.slot === slot) ? slot : autoSlot(color, slots));

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <ChoiceSelect
        label={t(mesh.paintColors.length ? 'slicer.colors.base' : 'slicer.colors.object')}
        value={chosen(object.slot, mesh.color)}
        options={options}
        onChange={(value) => onChange({ ...object, slot: Number(value) })}
      />
      {mesh.paintColors.map((color, index) => (
        <ChoiceSelect
          key={color}
          label={t('slicer.colors.painted', { number: index + 1, color })}
          value={chosen(object.paintSlots[index] ?? null, color)}
          options={options}
          onChange={(value) =>
            onChange({
              ...object,
              paintSlots: mesh.paintColors.map((_, i) =>
                i === index ? Number(value) : (object.paintSlots[i] ?? null),
              ),
            })
          }
        />
      ))}
    </div>
  );
}
