// Position, turn and size of the selected object in numbers, and what can be done with it. Everything the view does by
// touch can be done here by keyboard too.
import { useState } from 'react';
import { Button, LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { CopyIcon, RotateCcwIcon, ScanIcon, Trash2Icon } from 'lucide-react';
import { axisRotation, multiplyQuat } from '../../../shared/slicer/geometry';
import type { PlateObject, Vec3 } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { NumberInput } from './NumberInput';

/** What the server keeps: the scale per axis and the position. */
const SCALE = { min: 0.001, max: 1000 };
const MAX_POSITION = 10_000;

const onPlateRange = (value: number) => Math.max(-MAX_POSITION, Math.min(MAX_POSITION, value));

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
  const { t, language } = usePrinterTranslations();
  /** The object as it was when a size was refused; any change makes it another one. */
  const [refused, setRefused] = useState<PlateObject | null>(null);
  const turn = (axis: 0 | 1 | 2, degrees: number) =>
    onChange({ ...object, rotation: multiplyQuat(axisRotation(axis, degrees), object.rotation) });
  const scaleBy = (factor: number) => {
    const scale = object.scale.map((value) => Math.round(value * factor * 1e5) / 1e5) as Vec3;
    const fits = scale.every((value) => value >= SCALE.min && value <= SCALE.max);
    setRefused(fits ? null : object);
    if (fits) onChange({ ...object, scale });
  };
  // All axes are scaled alike, so the smallest and largest of them set how far the size can go.
  const percent = (factor: number) => (factor * 100).toLocaleString(language, { maximumFractionDigits: 1 });
  const smallest = (SCALE.min / Math.min(...object.scale)) * object.scale[0];
  const largest = (SCALE.max / Math.max(...object.scale)) * object.scale[0];

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <div className="pr:grid pr:grid-cols-2 pr:gap-2">
        <NumberInput
          label={t('slicer.object.x')}
          value={object.x}
          onCommit={(x) => onChange({ ...object, x: onPlateRange(x) })}
        />
        <NumberInput
          label={t('slicer.object.y')}
          value={object.y}
          onCommit={(y) => onChange({ ...object, y: onPlateRange(y) })}
        />
      </div>
      <div className="pr:grid pr:grid-cols-3 pr:gap-2">
        {([0, 1, 2] as const).map((axis) => (
          <NumberInput
            key={axis}
            label={t(`slicer.object.size${axis}`)}
            value={size[axis]}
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
      <p className="pr:text-xs pr:text-muted">{t('slicer.object.sizeHint')}</p>
      {refused === object && (
        <StatusAlert
          role="alert"
          status="warning"
          title={t('slicer.object.sizeLimit', { min: percent(smallest), max: percent(largest) })}
        />
      )}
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
      {layFlat && (
        <p className="pr:text-xs pr:text-muted" role="status">
          {t('slicer.object.layFlatHint')}
        </p>
      )}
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
