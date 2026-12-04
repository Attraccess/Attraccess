import { ArrowLeft } from 'lucide-react';
import { Button } from '@heroui/react';
import { usePublishedPageTitle, useTranslations } from '@attraccess/plugins-frontend-ui';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { useActiveNavLabel } from './useActiveNavLabel';

/** The mobile top bar: the title and back action of the page's main header, or else the current entry's label. */
export function MobileAppBar() {
  const { t } = useTranslations({ en, de });
  const page = usePublishedPageTitle();
  const navLabel = useActiveNavLabel();

  return (
    <header
      className="flex h-12 shrink-0 items-center border-b border-separator bg-surface pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
      data-cy="mobile-app-bar"
    >
      {page?.onBack && (
        <Button
          variant="ghost"
          isIconOnly
          className="ml-0.5 size-11 shrink-0"
          aria-label={t('back')}
          onPress={page.onBack}
          data-cy="back-button"
        >
          <ArrowLeft className="size-5" />
        </Button>
      )}
      {/* The page keeps its own heading for screen readers, so the copy of a published title is hidden from them.
          A title node such as "name + chip" is laid out inline, so that the whole line truncates. */}
      <div
        className={`min-w-0 flex-1 truncate pr-3.5 text-[17px] font-bold [&>span]:inline [&>span>*]:ml-2 [&>span>*]:align-middle ${page?.onBack ? 'pl-1' : 'pl-3.5'}`}
        aria-hidden={page ? true : undefined}
        data-cy="mobile-app-bar-title"
      >
        {page ? page.title : (navLabel ?? 'Attraccess')}
      </div>
    </header>
  );
}
