// What the colours of the layers mean, what they are told apart by, and hiding kinds of lines.
import { Button } from '@attraccess/plugins-frontend-ui';
import { EyeIcon, EyeOffIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import type { LegendEntry } from './layerColors';
import type { ColorBy } from './scene/trackMaterial';

export function LayerLegend({
  by,
  onBy,
  entries,
  hidden,
  onHidden,
}: {
  by: ColorBy;
  onBy: (by: ColorBy) => void;
  entries: LegendEntry[];
  /** Kinds of lines that are not shown. */
  hidden: ReadonlySet<number>;
  onHidden: (hidden: ReadonlySet<number>) => void;
}) {
  const { t } = usePrinterTranslations();
  const toggle = (key: number) => {
    const next = new Set(hidden);
    if (!next.delete(key)) next.add(key);
    onHidden(next);
  };
  return (
    <div className="pr:flex pr:min-h-0 pr:flex-col pr:gap-2 pr:p-3">
      <ChoiceSelect
        label={t('slicer.check.colorBy')}
        value={by}
        options={[
          { value: 'feature', label: t('slicer.check.byLineType') },
          { value: 'tool', label: t('slicer.check.byFilament') },
        ]}
        onChange={(value) => onBy(value as ColorBy)}
      />
      <ul className="pr:-mx-1 pr:min-h-0 pr:overflow-y-auto pr:text-sm">
        {[...entries]
          .sort((a, b) => a.rank - b.rank)
          .map(({ key, name, color }) => {
            const isHidden = by === 'feature' && hidden.has(key);
            return (
              <li key={key} className="pr:flex pr:min-h-8 pr:items-center pr:gap-2 pr:px-1">
                <span
                  aria-hidden
                  className="pr:size-3 pr:shrink-0 pr:rounded-sm pr:border pr:border-border"
                  style={{ backgroundColor: color, opacity: isHidden ? 0.35 : 1 }}
                />
                <span className={`pr:min-w-0 pr:flex-1 pr:wrap-anywhere ${isHidden ? 'pr:text-muted' : ''}`}>
                  {name}
                </span>
                {by === 'feature' && (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label={t(isHidden ? 'slicer.check.showLines' : 'slicer.check.hideLines', { name })}
                    onPress={() => toggle(key)}
                  >
                    {isHidden ? <EyeOffIcon className="pr:size-4" /> : <EyeIcon className="pr:size-4" />}
                  </Button>
                )}
              </li>
            );
          })}
      </ul>
    </div>
  );
}
