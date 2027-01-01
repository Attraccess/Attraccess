// Prepare or preview: the plate to work on or the finished slice.
import { ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { BoxIcon, LayersIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';

/** What the canvas shows: the plate to work on or the finished slice. */
export type EditorSide = 'prepare' | 'preview';

/** The usual look of a chosen one can hardly be told from the other here. */
const CHOSEN =
  'pr:[--toggle-button-bg-selected:var(--accent)] pr:[--toggle-button-bg-selected-hover:var(--accent)] pr:[--toggle-button-bg-selected-pressed:var(--accent)] pr:[--toggle-button-fg-selected:var(--accent-foreground)]';

export function SideSwitch({
  side,
  hasResult,
  onSide,
}: {
  side: EditorSide;
  /** Without one there is nothing to preview. */
  hasResult: boolean;
  onSide: (side: EditorSide) => void;
}) {
  const { t } = usePrinterTranslations();
  return (
    <ToggleButtonGroup
      aria-label={t('slicer.check.view')}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[side]}
      onSelectionChange={([next]) => next && onSide(next as EditorSide)}
    >
      {/* On a phone the name of the printer needs the room of the icons. */}
      <ToggleButton id="prepare" className={CHOSEN}>
        <BoxIcon aria-hidden className="pr:size-4 pr:max-sm:hidden" /> {t('slicer.tabs.prepare')}
      </ToggleButton>
      <ToggleButton id="preview" isDisabled={!hasResult} className={CHOSEN}>
        <ToggleButtonGroup.Separator />
        <LayersIcon aria-hidden className="pr:size-4 pr:max-sm:hidden" /> {t('slicer.tabs.preview')}
      </ToggleButton>
    </ToggleButtonGroup>
  );
}
