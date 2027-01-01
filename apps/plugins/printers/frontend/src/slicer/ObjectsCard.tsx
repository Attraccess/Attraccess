// The parts on the plate as a list, over the canvas at its bottom left.
import { useEffect, useRef, useState } from 'react';
import { Button, SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { ChevronDownIcon, ChevronUpIcon, TriangleAlertIcon } from 'lucide-react';
import type { PlateObject } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ColorDot } from '../shared/ColorDot';
import { FloatingCard } from './FloatingCard';

export function ObjectsCard({
  objects,
  colors,
  marked,
  selected,
  onSelect,
  isInitiallyOpen,
}: {
  objects: PlateObject[];
  /** The colours each prints in, its own first. */
  colors: ReadonlyMap<string, string[]>;
  /** The ones that do not fit. */
  marked: ReadonlySet<string>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Closed where there is little room. */
  isInitiallyOpen: boolean;
}) {
  const { t } = usePrinterTranslations();
  const box = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const isOpen = chosen ?? isInitiallyOpen;

  // A copy or a tap on the plate selects an object whose card may be out of sight in the list.
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      box.current?.querySelector('[role=option][aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' }),
    );
    return () => cancelAnimationFrame(frame);
    // What is said about a part that does not fit makes the cards higher.
  }, [selected, objects.length, marked.size, isOpen]);

  if (objects.length === 0) return null;
  return (
    <FloatingCard className="pr:flex pr:max-h-full pr:w-60 pr:max-w-full pr:flex-col" dataCy="printers-slicer-objects">
      <Button
        variant="ghost"
        fullWidth
        className="pr:shrink-0 pr:*:w-full pr:*:justify-between"
        aria-expanded={isOpen}
        onPress={() => setChosen(!isOpen)}
      >
        <span className="pr:flex pr:items-center pr:gap-2">
          {t('slicer.prepare.objectCount', { number: objects.length })}
          {marked.size > 0 && !isOpen && (
            <span className="pr:text-xs pr:text-danger">{t('slicer.prepare.someOutside')}</span>
          )}
        </span>
        {isOpen ? <ChevronDownIcon className="pr:size-4" /> : <ChevronUpIcon className="pr:size-4" />}
      </Button>
      {isOpen && (
        <div ref={box} className="pr:min-h-0 pr:px-1 pr:pb-1">
          <SelectableCardList
            aria-label={t('slicer.prepare.objects')}
            selectionMode="single"
            selectedId={selected}
            items={objects}
            getItemId={(item) => item.id}
            getItemTextValue={(item) => item.name}
            maxHeight="11rem"
            renderItem={(item) => (
              <span className="pr:flex pr:min-w-0 pr:flex-col">
                <span className="pr:flex pr:min-w-0 pr:items-center pr:gap-2 pr:text-sm">
                  <ColorDot color={colors.get(item.id)?.[0]} />
                  <span className="pr:min-w-0 pr:truncate" title={item.name}>
                    {item.name}
                  </span>
                </span>
                {marked.has(item.id) && (
                  // The words are not red: on a selected card in dark mode they could hardly be read.
                  <span className="pr:flex pr:gap-1 pr:text-xs">
                    <TriangleAlertIcon aria-hidden className="pr:size-3.5 pr:shrink-0 pr:text-danger" />
                    {t('slicer.prepare.outside')}
                  </span>
                )}
              </span>
            )}
            onSelectionChange={(next) => onSelect(next === null ? null : String(next))}
          />
        </div>
      )}
    </FloatingCard>
  );
}
