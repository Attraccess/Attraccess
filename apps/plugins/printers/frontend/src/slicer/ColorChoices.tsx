// Which loaded material each colour of an object prints in, preselected by likeness.
import type { MeshInfo, PlateObject, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { slotName } from '../shared/slotName';

export function ColorChoices({
  slots,
  pick,
  object,
  mesh,
  onChange,
}: {
  slots: SlicerContext['slots'];
  /** The slot a colour of the plate prints in, see `slotPicker`. */
  pick: (chosen: number | null, color: string | null) => number | null;
  object: PlateObject;
  mesh: MeshInfo;
  onChange: (object: PlateObject) => void;
}) {
  const { t } = usePrinterTranslations();
  const options = slots.map((slot) => ({
    value: String(slot.slot),
    label: [slotName(slot.name, t), slot.type].filter(Boolean).join(' · '),
    color: slot.color,
  }));
  const chosen = (slot: number | null, color: string | null) => String(pick(slot, color));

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
