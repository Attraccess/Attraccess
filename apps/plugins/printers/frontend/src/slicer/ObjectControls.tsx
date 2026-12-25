// Position, turn and size of the selected object in numbers, and what can be done with it. Everything the view does by
// touch can be done here by keyboard too.
import { Button, LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { CopyIcon, RotateCcwIcon, ScanIcon, Trash2Icon } from 'lucide-react';
import { axisRotation, multiplyQuat } from '../../../shared/slicer/geometry';
import type { PlateObject, Vec3 } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { NumberInput } from './NumberInput';

export function ObjectControls({
  object,
  size,
  layFlat,
  onLayFlat,
  onChange,
  onCopy,
  onDelete,
}: {
  object: PlateObject;
  size: Vec3;
  layFlat: boolean;
  onLayFlat: (active: boolean) => void;
  onChange: (object: PlateObject) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const { t } = usePrinterTranslations();
  const turn = (axis: 0 | 1 | 2, degrees: number) =>
    onChange({ ...object, rotation: multiplyQuat(axisRotation(axis, degrees), object.rotation) });
  const scaleBy = (factor: number) => {
    if (factor > 0)
      onChange({ ...object, scale: object.scale.map((value) => Math.round(value * factor * 1e5) / 1e5) as Vec3 });
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <div className="pr:grid pr:grid-cols-2 pr:gap-2">
        <NumberInput label={t('slicer.object.x')} value={object.x} onCommit={(x) => onChange({ ...object, x })} />
        <NumberInput label={t('slicer.object.y')} value={object.y} onCommit={(y) => onChange({ ...object, y })} />
      </div>
      <div className="pr:grid pr:grid-cols-3 pr:gap-2">
        {([0, 1, 2] as const).map((axis) => (
          <NumberInput
            key={axis}
            label={t(`slicer.object.size${axis}`)}
            value={size[axis]}
            // Sizes change together, so the shape stays.
            onCommit={(next) => scaleBy(next / size[axis])}
          />
        ))}
      </div>
      <div className="pr:grid pr:grid-cols-2 pr:gap-2">
        <NumberInput
          label={t('slicer.object.scale')}
          value={object.scale[0] * 100}
          onCommit={(percent) => scaleBy(percent / 100 / object.scale[0])}
        />
        <NumberInput label={t('slicer.object.turnBy')} value={0} onCommit={(degrees) => turn(2, degrees)} />
      </div>
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        {([0, 1, 2] as const).map((axis) => (
          <Button key={axis} size="sm" variant="secondary" onPress={() => turn(axis, 90)}>
            <RotateCcwIcon className="pr:size-4" /> {t(`slicer.object.turn${axis}`)}
          </Button>
        ))}
      </div>
      <LabeledSwitch isSelected={layFlat} onChange={onLayFlat}>
        <span className="pr:flex pr:items-center pr:gap-2">
          <ScanIcon className="pr:size-4" /> {t('slicer.object.layFlat')}
        </span>
      </LabeledSwitch>
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        <Button size="sm" variant="secondary" onPress={onCopy}>
          <CopyIcon className="pr:size-4" /> {t('slicer.object.copy')}
        </Button>
        <Button size="sm" variant="secondary" onPress={onDelete}>
          <Trash2Icon className="pr:size-4" /> {t('slicer.object.delete')}
        </Button>
      </div>
    </div>
  );
}
