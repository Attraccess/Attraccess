// Where a file stands on the printers, as words with an icon. Used by the file list.
import { Chip } from '@heroui/react';
import { CheckIcon, ClockIcon, LoaderIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import type { FilePrinterState } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';

/** More printers than these are told as a number. */
const SHOWN = 3;

const LOOK = {
  ready: ['success', CheckIcon],
  outdated: ['warning', RefreshCwIcon],
  waiting: ['default', ClockIcon],
  running: ['accent', LoaderIcon],
  failed: ['danger', TriangleAlertIcon],
  none: ['default', ClockIcon],
} as const;

/** Why a file says nothing about any printer. */
export type NoStanding = 'none' | 'noPrinter' | 'unassigned';

export function StandingChips({ printers, empty }: { printers: FilePrinterState[]; empty: NoStanding }) {
  const { t } = usePrinterTranslations();
  if (printers.length === 0) return <span className="pr:text-sm pr:text-muted">{t(`slicer.standing.${empty}`)}</span>;
  return (
    <ul className="pr:flex pr:flex-wrap pr:items-center pr:gap-1">
      {printers.slice(0, SHOWN).map((printer) => {
        const [color, Icon] = LOOK[printer.state];
        return (
          <li key={printer.printerId}>
            <Chip variant="soft" color={color}>
              <Icon className="pr:size-3 pr:shrink-0" aria-hidden />
              {printer.state === 'ready' ? (
                <>
                  <span className="pr:sr-only">{t('slicer.standing.ready')}: </span>
                  {printer.name}
                </>
              ) : (
                t(`slicer.chip.${printer.state}`, { name: printer.name })
              )}
            </Chip>
          </li>
        );
      })}
      {printers.length > SHOWN && (
        <li className="pr:text-sm pr:text-muted">{t('slicer.files.more', { number: printers.length - SHOWN })}</li>
      )}
    </ul>
  );
}
