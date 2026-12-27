// The sliced layers in 3D with a layer slider and a legend of their colours.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Label, Slider, Spinner } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { BuildVolume, SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ColorDot } from '../shared/ColorDot';
import { errorText } from '../shared/errorText';
import { legendOf } from './layerColors';
import type { LayerPath } from './scene/meshData';
import { SceneNotice } from './SceneNotice';
import { useScene } from './useScene';

export function LayerView({
  path,
  error,
  volume,
  filaments,
  slots,
}: {
  /** Undefined while it is loaded, see `useToolpath`. */
  path: LayerPath | undefined;
  error: unknown;
  volume: BuildVolume;
  filaments: SliceStats['filaments'];
  slots: SlicerContext['slots'];
}) {
  const { t, language } = usePrinterTranslations();
  const host = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<number | null>(null);
  const { by, colors, entries } = legendOf(filaments, path?.features ?? [], slots, t);
  const colorKey = colors.join();

  const load = useCallback(async () => {
    const { createLayerScene } = await import('./scene/layerScene');
    return (element: HTMLElement) => {
      const created = createLayerScene(element, volume);
      created.show(path as LayerPath, colorKey.split(','), by);
      return created;
    };
  }, [path, volume, colorKey, by]);
  const { scene, problem } = useScene(host, path ? load : null);

  const count = path?.layers.length ?? 0;
  const shown = Math.min(layer ?? count, count);
  useEffect(() => scene?.upTo(shown - 1), [scene, shown]);

  if (problem) return <SceneNotice problem={problem} />;
  if (error && !path) return <StatusAlert status="danger" title={errorText(error, language)} />;

  return (
    <div className="pr:flex pr:h-full pr:flex-col pr:gap-2">
      <div className="pr:relative pr:min-h-0 pr:flex-1">
        {!scene && <Spinner className="pr:absolute pr:inset-0 pr:m-auto" />}
        <div ref={host} className="pr:h-full pr:w-full" aria-hidden />
      </div>
      {path?.truncated && <p className="pr:text-xs pr:text-warning">{t('slicer.check.truncated')}</p>}
      {count > 1 && (
        <Slider minValue={1} maxValue={count} value={shown} onChange={(value) => setLayer(Number(value))}>
          <Label>{t('slicer.check.layer', { layer: shown, total: count })}</Label>
          <Slider.Track>
            <Slider.Fill />
            <Slider.Thumb />
          </Slider.Track>
        </Slider>
      )}
      <ul className="pr:flex pr:flex-wrap pr:gap-x-3 pr:gap-y-1 pr:text-xs pr:text-muted">
        {entries.map((entry, index) => (
          <li key={index} className="pr:flex pr:items-center pr:gap-1">
            <ColorDot color={entry.color} />
            {entry.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
