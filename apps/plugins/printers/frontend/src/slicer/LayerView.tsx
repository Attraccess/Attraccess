// The sliced layers as they will be printed, with a slider through them and a legend of their colours.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import type { BuildVolume, SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import type { Room } from './EditorLayout';
import { FloatingCard } from './FloatingCard';
import { legendOf } from './layerColors';
import { LayerLegend } from './LayerLegend';
import { LayerSlider } from './LayerSlider';
import type { LayerPath } from './scene/meshData';
import type { ColorBy } from './scene/trackMaterial';
import { SceneNotice } from './SceneNotice';
import { useScene } from './useScene';
import { useSize } from './useSize';

const NONE: ReadonlySet<number> = new Set();

/** What the slider covers of the canvas, with its distance to the edge. */
const SLIDER_WIDTH = 70;

export function LayerView({
  path,
  error,
  onRetry,
  volume,
  filaments,
  slots,
  room,
}: {
  /** Undefined while it is loaded, see `useToolpath`. */
  path: LayerPath | undefined;
  error: unknown;
  onRetry: () => void;
  volume: BuildVolume;
  filaments: SliceStats['filaments'];
  slots: SlicerContext['slots'];
  room: Room;
}) {
  const { t } = usePrinterTranslations();
  const host = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<number | null>(null);
  const [chosenBy, setBy] = useState<ColorBy | null>(null);
  const [hidden, setHidden] = useState(NONE);
  const [isLegendOpen, setLegendOpen] = useState(!room.isSheet);
  const by = chosenBy ?? (filaments.length > 1 ? 'tool' : 'feature');
  const entries = useMemo(
    () => legendOf(by, filaments, path?.features ?? [], slots, t),
    [by, filaments, path, slots, t],
  );

  const load = useCallback(async () => {
    const { createLayerScene } = await import('./scene/layerScene');
    return (element: HTMLElement) => createLayerScene(element, volume, path as LayerPath);
  }, [path, volume]);
  const { scene, problem } = useScene(host, path ? load : null);

  const count = path?.layers.length ?? 0;
  const shown = Math.min(layer ?? count, count);
  const colors = entries.map((entry) => entry.color).join();
  const [legend, { width: legendWidth }] = useSize();
  const { right, top, bottom } = room.insets;
  // On a phone there is no room beside the legend; it is closed there.
  const left = room.insets.left + (room.isSheet || !legendWidth ? 0 : legendWidth + 12);
  useEffect(
    () => scene?.setInsets({ left, right: right + SLIDER_WIDTH, top, bottom }),
    [scene, left, right, top, bottom],
  );
  useEffect(() => scene?.paint(by, colors.split(','), by === 'feature' ? hidden : NONE), [scene, by, colors, hidden]);
  useEffect(() => scene?.upTo(shown - 1), [scene, shown]);

  if (problem || (error && !path))
    return (
      <div className="pr:absolute pr:inset-0 pr:flex pr:items-center pr:justify-center" style={padding(room)}>
        {problem ? (
          <SceneNotice problem={problem} />
        ) : (
          <StatusAlert status="warning" title={t('slicer.check.noPicture')}>
            <Button size="sm" variant="secondary" onPress={onRetry}>
              {t('slicer.setup.retry')}
            </Button>
          </StatusAlert>
        )}
      </div>
    );

  return (
    <>
      {!scene && <Spinner className="pr:absolute pr:inset-0 pr:m-auto" />}
      <div ref={host} className="pr:absolute pr:inset-0" aria-hidden data-cy="printers-slicer-layers" />
      <div
        // Of its own, or the thumb of the slider would lie on the open sheet.
        className="pr:pointer-events-none pr:absolute pr:isolate pr:flex pr:items-start pr:justify-between pr:gap-3"
        style={{ left: 12, top: top + 12, right: right + 12, bottom: bottom + 12 }}
      >
        <div className="pr:flex pr:max-h-full pr:min-w-0 pr:flex-col pr:items-start pr:gap-2">
          <FloatingCard ref={legend} className="pr:flex pr:max-h-full pr:min-h-0 pr:max-w-56 pr:flex-col">
            {room.isSheet && (
              <Button
                variant="ghost"
                aria-expanded={isLegendOpen}
                onPress={() => setLegendOpen((open) => !open)}
                className="pr:shrink-0"
              >
                {t(by === 'tool' ? 'slicer.check.byFilament' : 'slicer.check.byLineType')}
                {isLegendOpen ? <ChevronUpIcon className="pr:size-4" /> : <ChevronDownIcon className="pr:size-4" />}
              </Button>
            )}
            {(isLegendOpen || !room.isSheet) && (
              <LayerLegend by={by} onBy={setBy} entries={entries} hidden={hidden} onHidden={setHidden} />
            )}
          </FloatingCard>
          {path?.truncated && (
            <FloatingCard className="pr:max-w-56 pr:px-3 pr:py-2 pr:text-xs">
              {t('slicer.check.truncated')}
            </FloatingCard>
          )}
        </div>
        {count > 1 && path && (
          <div className="pr:h-full pr:shrink-0" style={{ paddingBottom: room.corner }}>
            <FloatingCard className="pr:h-full pr:max-h-[36rem]">
              <LayerSlider shown={shown} layers={path.layers} onChange={setLayer} />
            </FloatingCard>
          </div>
        )}
      </div>
    </>
  );
}

const padding = ({ insets }: Room) => ({
  paddingLeft: 16,
  paddingRight: insets.right + 16,
  paddingTop: insets.top + 16,
  paddingBottom: insets.bottom + 16,
});
