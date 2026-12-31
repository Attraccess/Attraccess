// Up to which layer the print is shown, as a slider that stands upright like the print does.
import { Slider } from '@heroui/react';
import { usePrinterTranslations } from '../i18n';

/** The length of the thumb in px. */
const THUMB = 40;

export function LayerSlider({
  shown,
  layers,
  onChange,
}: {
  /** The topmost layer shown, counted from 1. */
  shown: number;
  layers: readonly { z: number }[];
  onChange: (layer: number) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const height = layers[shown - 1]?.z ?? 0;
  const text = t('slicer.check.layerAt', {
    layer: shown,
    height: height.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 2 }),
  });
  return (
    <div className="pr:relative pr:flex pr:h-full pr:w-14 pr:flex-col pr:items-center pr:gap-2 pr:py-3 pr:text-xs pr:text-muted pr:tabular-nums">
      <span aria-hidden>{layers.length}</span>
      <div className="pr:relative pr:min-h-0 pr:flex-1">
        <Slider
          orientation="vertical"
          minValue={1}
          maxValue={layers.length}
          value={shown}
          onChange={(value) => onChange(Number(value))}
          aria-label={t('slicer.check.upTo')}
          className="pr:h-full"
        >
          <Slider.Track>
            <Slider.Fill />
            <Slider.Thumb />
          </Slider.Track>
        </Slider>
        <output
          // The middle of the thumb stops half its size before each end.
          style={{
            bottom: `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${(shown - 1) / Math.max(layers.length - 1, 1)})`,
          }}
          className="pr:pointer-events-none pr:absolute pr:right-full pr:mr-5 pr:translate-y-1/2 pr:rounded-lg pr:bg-surface pr:px-2 pr:py-1 pr:whitespace-nowrap pr:text-foreground pr:shadow"
        >
          {text}
        </output>
      </div>
      <span aria-hidden>1</span>
    </div>
  );
}
