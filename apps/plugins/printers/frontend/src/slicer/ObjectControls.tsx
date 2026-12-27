// Position, turn and size of the selected object in numbers, and what can be done with it. Everything the view does by
// touch can be done here by keyboard too.
import { useState } from 'react';
import { Button, ConfirmableButton, LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { CopyIcon, RotateCcwIcon, ScanIcon, Trash2Icon } from 'lucide-react';
import { axisRotation, multiplyQuat } from '../../../shared/slicer/geometry';
import { MAX_OBJECTS } from '../../../shared/slicer/limits';
import type { PlateObject, Vec3 } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { NumberInput } from './NumberInput';

/** What the server keeps: the scale per axis and the position. */
const SCALE = { min: 0.001, max: 1000 };
const MAX_POSITION = 10_000;
const AXES = [0, 1, 2] as const;

const onPlateRange = (value: number) => Math.max(-MAX_POSITION, Math.min(MAX_POSITION, value));

export function ObjectControls({
  object,
  size,
  mayCopy,
  layFlat,
  onLayFlat,
  onChange,
  onCopy,
  onDelete,
}: {
  object: PlateObject;
  size: Vec3;
  /** False when the plate holds as many objects as it may. */
  mayCopy: boolean;
  layFlat: boolean;
  onLayFlat: (active: boolean) => void;
  /** Told as a patch of the object as it is then: a typed number takes effect after other changes. */
  onChange: (patch: (object: PlateObject) => Partial<PlateObject>) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  /** The object as it was when a size was refused; any change makes it another one. */
  const [refused, setRefused] = useState<PlateObject | null>(null);
  const turn = (axis: 0 | 1 | 2, degrees: number) =>
    onChange(({ rotation }) => ({ rotation: multiplyQuat(axisRotation(axis, degrees), rotation) }));
  const scaleBy = (factor: number) => {
    const scale = object.scale.map((value) => Math.round(value * factor * 1e5) / 1e5) as Vec3;
    const fits = scale.every((value) => value >= SCALE.min && value <= SCALE.max);
    setRefused(fits ? null : object);
    if (fits) onChange(() => ({ scale }));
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
          signed
          onCommit={(x) => onChange(() => ({ x: onPlateRange(x) }))}
        />
        <NumberInput
          label={t('slicer.object.y')}
          value={object.y}
          signed
          onCommit={(y) => onChange(() => ({ y: onPlateRange(y) }))}
        />
      </div>
      <div className="pr:grid pr:grid-cols-3 pr:gap-2">
        {AXES.map((axis) => (
          <NumberInput
            key={axis}
            label={t(`slicer.object.size${axis}`)}
            value={size[axis]}
            onCommit={(next) => scaleBy(next / size[axis])}
          />
        ))}
      </div>
      <NumberInput
        label={t('slicer.object.scale')}
        value={object.scale[0] * 100}
        onCommit={(percent) => scaleBy(percent / 100 / object.scale[0])}
      />
      <p className="pr:text-xs pr:text-muted">{t('slicer.object.sizeHint')}</p>
      {refused === object && (
        <StatusAlert
          role="alert"
          status="warning"
          title={t('slicer.object.sizeLimit', { min: percent(smallest), max: percent(largest) })}
        />
      )}
      <div className="pr:grid pr:grid-cols-3 pr:gap-2">
        {AXES.map((axis) => (
          <NumberInput
            key={axis}
            label={t(`slicer.object.turnBy${axis}`)}
            value={0}
            signed
            onCommit={(degrees) => turn(axis, degrees)}
          />
        ))}
      </div>
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        {AXES.map((axis) => (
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
        <Button size="sm" variant="secondary" onPress={onCopy} isDisabled={!mayCopy}>
          <CopyIcon className="pr:size-4" /> {t('slicer.object.copy')}
        </Button>
        <ConfirmableButton
          status="error"
          label={t('slicer.object.delete')}
          icon={<Trash2Icon className="pr:size-4" />}
          buttonProps={{ size: 'sm', variant: 'secondary' }}
          confirm={{
            title: t('slicer.object.deleteTitle'),
            message: t('slicer.object.deleteText', { name: object.name }),
          }}
          onConfirm={onDelete}
        />
      </div>
      {!mayCopy && <p className="pr:text-xs pr:text-muted">{t('slicer.object.copyLimit', { max: MAX_OBJECTS })}</p>}
    </div>
  );
}
