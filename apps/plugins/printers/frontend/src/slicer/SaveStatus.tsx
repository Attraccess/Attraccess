// Whether what is shown is saved.
import { CheckIcon, LoaderCircleIcon, TriangleAlertIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';

export type SaveState = 'saved' | 'saving' | 'failed';

const SAVE_ICONS = { saved: CheckIcon, saving: LoaderCircleIcon, failed: TriangleAlertIcon };

export function SaveStatus({ state, isIconOnly }: { state: SaveState; isIconOnly?: boolean }) {
  const { t } = usePrinterTranslations();
  const Icon = SAVE_ICONS[state];
  return (
    <span
      className={`pr:shrink-0 pr:text-sm ${state === 'failed' ? 'pr:text-danger' : 'pr:text-muted'}`}
      data-cy="printers-slicer-saved"
    >
      <Icon
        aria-hidden
        className={`pr:size-4 ${isIconOnly ? '' : 'pr:lg:hidden'} ${state === 'saving' ? 'pr:motion-safe:animate-spin' : ''}`}
      />
      <span className={isIconOnly ? 'pr:sr-only' : 'pr:max-lg:sr-only'}>{t(`slicer.saveState.${state}`)}</span>
    </span>
  );
}
