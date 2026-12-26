// The sliced layers in 3D with a layer slider and a legend of their colours.
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Label, Slider, Spinner } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { BuildVolume, SliceStats } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ColorDot } from '../shared/ColorDot';
import { errorText } from '../shared/errorText';
import { readLayerPath } from './scene/meshData';
import { hasWebGl, isWeakDevice } from './scene/webgl';
import { fetchToolpath } from './slicerApi';

/**
 * Colours of the kinds of lines, when only one material is printed: as many as OrcaSlicer has kinds, none too light or
 * too dark for either theme.
 */
const FEATURE_COLORS = [
  '#e8793a',
  '#3b82c4',
  '#2fa66b',
  '#8e5bd1',
  '#e3b505',
  '#d64550',
  '#22b8cf',
  '#e064b7',
  '#8c6239',
  '#9aa3ad',
  '#8fbf26',
  '#4a5ed1',
  '#f59fb8',
  '#12806f',
  '#8a8a1f',
  '#8cc8f5',
  '#a1286a',
  '#f7b98b',
  '#5f7389',
  '#bda4e8',
];

/** The names OrcaSlicer writes into the G-code, with their keys in the translations. */
const FEATURE_KEYS: Record<string, string> = {
  'Inner wall': 'innerWall',
  'Outer wall': 'outerWall',
  'Overhang wall': 'overhangWall',
  'Sparse infill': 'sparseInfill',
  'Internal solid infill': 'solidInfill',
  'Top surface': 'topSurface',
  'Bottom surface': 'bottomSurface',
  Ironing: 'ironing',
  Bridge: 'bridge',
  'Internal Bridge': 'internalBridge',
  'Gap infill': 'gapInfill',
  'Floating vertical shell': 'floatingShell',
  Skirt: 'skirt',
  Brim: 'brim',
  Support: 'support',
  'Support interface': 'supportInterface',
  'Support transition': 'supportTransition',
  'Prime tower': 'primeTower',
  Custom: 'custom',
  Multiple: 'multiple',
};

export function LayerView({
  printerId,
  projectId,
  jobId,
  volume,
  filaments,
}: {
  printerId: number;
  projectId: number;
  jobId: number;
  volume: BuildVolume;
  filaments: SliceStats['filaments'];
}) {
  const { t, language } = usePrinterTranslations();
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<{ upTo(layer: number): void } | null>(null);
  const [layer, setLayer] = useState<number | null>(null);
  const [supported] = useState(hasWebGl);
  const path = useQuery({
    queryKey: ['printers', 'toolpath', jobId],
    queryFn: async () => readLayerPath(await fetchToolpath(printerId, projectId, jobId, isWeakDevice())),
    enabled: supported,
    staleTime: Infinity,
    gcTime: 0,
  });
  const byTool = filaments.length > 1;
  const colors = byTool ? filaments.map((filament) => filament.color ?? '#9aa3ad') : FEATURE_COLORS;
  const colorKey = colors.join();

  useEffect(() => {
    const data = path.data;
    if (!data || !host.current) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void import('./scene/layerScene').then(({ createLayerScene }) => {
      if (disposed || !host.current) return;
      const created = createLayerScene(host.current, volume);
      created.show(data, colorKey.split(','), byTool ? 'tool' : 'feature');
      dispose = created.dispose;
      setScene(created);
    });
    return () => {
      disposed = true;
      setScene(null);
      dispose?.();
    };
  }, [path.data, volume, colorKey, byTool]);

  const count = path.data?.layers.length ?? 0;
  const shown = Math.min(layer ?? count, count);
  useEffect(() => scene?.upTo(shown - 1), [scene, shown]);

  if (!supported) return <StatusAlert status="warning" title={t('slicer.noWebGl')} />;
  if (path.isError) return <StatusAlert status="danger" title={errorText(path.error, language)} />;

  const legend = byTool
    ? filaments.map((filament, index) => ({ name: filament.type ?? `${index + 1}`, color: colors[index] }))
    : (path.data?.features ?? []).map((name, index) => ({
        name: FEATURE_KEYS[name] ? t(`slicer.feature.${FEATURE_KEYS[name]}`) : name,
        color: colors[index % colors.length],
      }));

  return (
    <div className="pr:flex pr:h-full pr:flex-col pr:gap-2">
      <div className="pr:relative pr:min-h-0 pr:flex-1">
        {!scene && <Spinner className="pr:absolute pr:inset-0 pr:m-auto" />}
        <div ref={host} className="pr:h-full pr:w-full" aria-hidden />
      </div>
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
        {legend.map((entry, index) => (
          <li key={index} className="pr:flex pr:items-center pr:gap-1">
            <ColorDot color={entry.color} />
            {entry.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
