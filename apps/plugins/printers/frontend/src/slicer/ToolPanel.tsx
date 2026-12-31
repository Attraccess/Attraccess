// The active tool in numbers. Everything its handles do on the plate can be done here by keyboard too.
import { useState, type ReactNode, type Ref } from 'react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ArrowDownToLineIcon, XIcon } from 'lucide-react';
import { axisRotation, multiplyQuat } from '../../../shared/slicer/geometry';
import type { PlateObject, Vec3 } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { FloatingCard } from './FloatingCard';
import { NumberInput } from './NumberInput';
import { onPlateRange, scaledBy, sizeRange } from './objectEdits';
import type { PlateTool } from './scene/plateScene';

const AXES = [0, 1, 2] as const;
/** The colours of the handles, so a field and its ring are known as the same. */
const AXIS_COLORS = ['pr:bg-red-500', 'pr:bg-green-600', 'pr:bg-blue-600'];

const rounded = (value: number) => Math.round(value * 100) / 100;

type Change = (patch: (object: PlateObject) => Partial<PlateObject>) => void;

export function ToolPanel({
  tool,
  object,
  size,
  refusedSize,
  isCompact,
  onTool,
  onClose,
  onChange,
  ref,
}: {
  tool: PlateTool;
  object: PlateObject;
  size: Vec3;
  /** The size asked for with the handles was too small or too large. */
  refusedSize: boolean;
  /** Wide and low, for the part to stay in sight on a phone. */
  isCompact: boolean;
  onTool: (tool: PlateTool) => void;
  onClose: () => void;
  /** Told as a patch of the object as it is then: a typed number takes effect after other changes. */
  onChange: Change;
  ref: Ref<HTMLDivElement>;
}) {
  const { t } = usePrinterTranslations();
  const title = t(`slicer.tools.${tool}`);
  return (
    <FloatingCard
      ref={ref}
      label={title}
      dataCy="printers-slicer-tool-panel"
      className={`pr:flex pr:max-h-full pr:flex-col pr:overflow-y-auto pr:p-3 ${isCompact ? 'pr:max-w-md pr:min-w-0 pr:flex-1 pr:gap-2' : 'pr:w-68 pr:min-w-0 pr:gap-3'}`}
    >
      <div className="pr:flex pr:items-center pr:justify-between">
        <h2 className="pr:text-sm pr:font-medium">{title}</h2>
        <Button isIconOnly size="sm" variant="ghost" aria-label={t('common.close')} onPress={onClose}>
          <XIcon className="pr:size-4" />
        </Button>
      </div>
      {tool === 'move' && <Position isCompact={isCompact} object={object} onChange={onChange} />}
      {tool === 'rotate' && <Turn isCompact={isCompact} onTool={onTool} onChange={onChange} />}
      {tool === 'size' && (
        <Size isCompact={isCompact} object={object} size={size} refused={refusedSize} onChange={onChange} />
      )}
      {tool === 'flat' && (
        <p className="pr:text-sm pr:text-muted" role="status">
          {t('slicer.object.layFlatHint')}
        </p>
      )}
    </FloatingCard>
  );
}

function Fields({ columns, children }: { columns: 2 | 3 | null; children: ReactNode }) {
  if (!columns) return children;
  return <div className={`pr:grid pr:gap-2 ${columns === 2 ? 'pr:grid-cols-2' : 'pr:grid-cols-3'}`}>{children}</div>;
}

function Position({ isCompact, object, onChange }: { isCompact: boolean; object: PlateObject; onChange: Change }) {
  const { t } = usePrinterTranslations();
  return (
    <Fields columns={isCompact ? 2 : null}>
      {(['x', 'y'] as const).map((axis) => (
        <NumberInput
          key={axis}
          isRow={!isCompact}
          label={t(`slicer.object.${axis}`)}
          value={rounded(object[axis])}
          signed
          onCommit={(value) => onChange(() => ({ [axis]: onPlateRange(value) }))}
        />
      ))}
    </Fields>
  );
}

function Turn({
  isCompact,
  onTool,
  onChange,
}: {
  isCompact: boolean;
  onTool: (tool: PlateTool) => void;
  onChange: Change;
}) {
  const { t } = usePrinterTranslations();
  const turn = (axis: 0 | 1 | 2, degrees: number) =>
    onChange(({ rotation }) => ({ rotation: multiplyQuat(axisRotation(axis, degrees), rotation) }));
  const dot = (axis: 0 | 1 | 2) => (
    <span aria-hidden className={`pr:block pr:size-2.5 pr:shrink-0 pr:rounded-full ${AXIS_COLORS[axis]}`} />
  );
  return (
    <>
      <Fields columns={isCompact ? 3 : null}>
        {AXES.map((axis) => (
          <div key={axis} className={`pr:flex pr:min-w-0 pr:gap-2 ${isCompact ? 'pr:flex-col' : 'pr:items-end'}`}>
            {!isCompact && <span className="pr:mb-3">{dot(axis)}</span>}
            <NumberInput
              label={t(`slicer.object.turnBy${axis}`)}
              shownLabel={
                isCompact ? (
                  <span className="pr:flex pr:items-center pr:gap-1.5">
                    {dot(axis)} {'XYZ'[axis]} (°)
                  </span>
                ) : undefined
              }
              value={0}
              signed
              onCommit={(degrees) => {
                if (degrees !== 0) turn(axis, degrees);
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              className={isCompact ? 'pr:w-full pr:min-w-0 pr:px-1' : 'pr:shrink-0'}
              aria-label={t(`slicer.object.turn${axis}`)}
              onPress={() => turn(axis, 90)}
            >
              +90°
            </Button>
          </div>
        ))}
      </Fields>
      <p className="pr:text-xs pr:text-muted">{t('slicer.object.turnHint')}</p>
      {!isCompact && (
        <Button size="sm" variant="secondary" onPress={() => onTool('flat')}>
          <ArrowDownToLineIcon className="pr:size-4" /> {t('slicer.tools.flatFace')}
        </Button>
      )}
    </>
  );
}

function Size({
  isCompact,
  object,
  size,
  refused,
  onChange,
}: {
  isCompact: boolean;
  object: PlateObject;
  size: Vec3;
  refused: boolean;
  onChange: Change;
}) {
  const { t, language } = usePrinterTranslations();
  /** The object as it was when a typed size was refused; any change makes it another one. */
  const [refusedAt, setRefusedAt] = useState<PlateObject | null>(null);
  const scaleBy = (factor: number) => {
    const scale = scaledBy(object, factor);
    setRefusedAt(scale ? null : object);
    if (scale) onChange(() => ({ scale }));
  };
  const percent = (factor: number) => (factor * 100).toLocaleString(language, { maximumFractionDigits: 1 });
  const { min, max } = sizeRange(object);
  return (
    <>
      <Fields columns={isCompact ? 2 : null}>
        {AXES.map((axis) => (
          <NumberInput
            key={axis}
            isRow={!isCompact}
            label={t(`slicer.object.size${axis}`)}
            value={rounded(size[axis])}
            onCommit={(next) => scaleBy(next / size[axis])}
          />
        ))}
        <NumberInput
          isRow={!isCompact}
          label={t('slicer.object.scale')}
          value={rounded(object.scale[0] * 100)}
          onCommit={(next) => scaleBy(next / 100 / object.scale[0])}
        />
      </Fields>
      <p className="pr:text-xs pr:text-muted">{t('slicer.object.sizeHint')}</p>
      {(refused || refusedAt === object) && (
        <StatusAlert
          role="alert"
          status="warning"
          title={t('slicer.object.sizeLimit', { min: percent(min), max: percent(max) })}
        />
      )}
    </>
  );
}
