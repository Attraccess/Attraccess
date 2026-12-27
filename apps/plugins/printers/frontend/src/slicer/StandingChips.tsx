// Where a file stands on the printers, as words with an icon. Used by the file list.
import type { ReactNode } from 'react';
import { Chip } from '@heroui/react';
import {
  CheckIcon,
  CircleDashedIcon,
  ClockIcon,
  LoaderIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from 'lucide-react';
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
  none: ['default', CircleDashedIcon],
} as const;

/** What needs the person comes first: with more printers than shown, the rest must be the harmless ones. */
const URGENCY: FilePrinterState['state'][] = ['failed', 'outdated', 'running', 'waiting', 'ready', 'none'];

/** Why a file says nothing about any printer. */
export type NoStanding = 'none' | 'noPrinter' | 'unassigned';

/** Where a file stands, as a word with its icon. */
export function Standing({ state, children }: { state: FilePrinterState['state']; children: ReactNode }) {
  const Icon: LucideIcon = LOOK[state][1];
  return (
    <span className="pr:flex pr:items-center pr:gap-1">
      <Icon className="pr:size-3 pr:shrink-0" aria-hidden />
      {children}
    </span>
  );
}

export function StandingChips({ printers, empty }: { printers: FilePrinterState[]; empty: NoStanding }) {
  const { t } = usePrinterTranslations();
  if (printers.length === 0)
    return (
      <span className="pr:text-sm pr:text-muted">
        <Standing state="none">{t(`slicer.standing.${empty}`)}</Standing>
      </span>
    );
  const sorted = [...printers].sort((a, b) => URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state));
  return (
    <ul className="pr:flex pr:flex-wrap pr:items-center pr:gap-1">
      {sorted.slice(0, SHOWN).map((printer) => {
        const [color, Icon] = LOOK[printer.state];
        return (
          <li key={printer.printerId} className="pr:min-w-0">
            <Chip variant="soft" color={color} className="pr:max-w-full">
              <Icon className="pr:size-3 pr:shrink-0" aria-hidden />
              <span className="pr:min-w-0 pr:whitespace-normal pr:wrap-anywhere">
                {printer.state === 'ready' ? (
                  <>
                    <span className="pr:sr-only">{t('slicer.standing.ready')}: </span>
                    {printer.name}
                  </>
                ) : (
                  t(`slicer.chip.${printer.state}`, { name: printer.name })
                )}
              </span>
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
