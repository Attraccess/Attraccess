import { useEffect, useRef } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { ChevronLeftIcon } from 'lucide-react';
import { usePrinterTranslations } from '../../i18n';

/** Heads a view that lies over the spools, and takes the focus when it opens. */
export function SubviewHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = usePrinterTranslations();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <div className="pr:flex pr:items-center pr:gap-2">
      <Button
        isIconOnly
        variant="ghost"
        aria-label={t('filament.backToSpools')}
        onPress={onBack}
        data-cy="printers-subview-back"
      >
        <ChevronLeftIcon className="pr:size-5" />
      </Button>
      <h3
        ref={heading}
        tabIndex={-1}
        className="pr:text-base pr:font-semibold pr:outline-none"
        data-cy="printers-subview-title"
      >
        {title}
      </h3>
    </div>
  );
}
