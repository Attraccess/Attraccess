// Which loaded material each colour of an object prints in, preselected by likeness.
import { isOffered } from '../../../shared/slicer/materials';
import type { OfferedFilament } from '../../../shared/slicer/materials';
import type { MeshInfo, PlateObject, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { ColorDot } from '../shared/ColorDot';
import { slotName } from '../shared/slotName';
import type { PickSlot } from './plateCheck';

/** A colour of the file by its name and as it looks. */
function ColorLabel({ text, color }: { text: string; color: string | null }) {
  return (
    <span className="pr:flex pr:items-center pr:gap-2">
      {text}
      <ColorDot color={color} />
    </span>
  );
}

export function ColorChoices({
  slots,
  filaments,
  pick,
  object,
  mesh,
  onChange,
}: {
  slots: SlicerContext['slots'];
  /** Missing while they are read. */
  filaments: readonly OfferedFilament[] | undefined;
  /** The slot a colour of the plate prints in, see `slotPicker`. */
  pick: PickSlot;
  object: PlateObject;
  mesh: MeshInfo;
  onChange: (patch: (object: PlateObject) => Partial<PlateObject>) => void;
}) {
  const { t } = usePrinterTranslations();
  const options = slots.map((slot) => ({
    value: String(slot.slot),
    label: [
      slotName(slot.name, t),
      slot.type,
      filaments && !isOffered(slot, filaments) && t('slicer.colors.notOffered'),
    ]
      .filter(Boolean)
      .join(' · '),
    color: slot.color,
  }));
  const chosen = (slot: number | null, color: string | null) => String(pick(slot, color));

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <ChoiceSelect
        label={
          <ColorLabel
            text={t(mesh.paintColors.length ? 'slicer.colors.base' : 'slicer.colors.object')}
            color={mesh.color}
          />
        }
        value={chosen(object.slot, mesh.color)}
        options={options}
        onChange={(value) => onChange(() => ({ slot: Number(value) }))}
      />
      {mesh.paintColors.map((color, index) => (
        <ChoiceSelect
          key={color}
          label={<ColorLabel text={t('slicer.colors.painted', { number: index + 1 })} color={color} />}
          value={chosen(object.paintSlots[index] ?? null, color)}
          options={options}
          onChange={(value) =>
            onChange(({ paintSlots }) => ({
              paintSlots: mesh.paintColors.map((_, i) => (i === index ? Number(value) : (paintSlots[i] ?? null))),
            }))
          }
        />
      ))}
    </div>
  );
}
