// The column of the spool that hangs outside the changer, or the only spool of a printer without one.
import type { ReactNode } from 'react';
import { usePrinterTranslations } from '../../i18n';

export function ExternalSpool({ isBesideUnit, children }: { isBesideUnit: boolean; children: ReactNode }) {
  const { t } = usePrinterTranslations();
  return (
    <div className="pr:flex pr:min-w-0 pr:flex-col pr:py-1 pr:@lg:py-2">
      <p className="pr:flex pr:min-h-9 pr:items-center pr:justify-center pr:truncate pr:text-xs pr:text-muted pr:@lg:text-[13px]">
        {t('filament.external')}
      </p>
      {/* In line with the spools of the changer, also when the row above those wraps. */}
      <ul className={isBesideUnit ? 'pr:mt-auto' : 'pr:mx-auto pr:w-28'} aria-label={t('filament.external')}>
        {children}
      </ul>
    </div>
  );
}
