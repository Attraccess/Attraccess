import { ArrowLeft } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { Button } from '@heroui/react';
import { usePublishedPageTitle, useTranslations } from '@attraccess/plugins-frontend-ui';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { SystemAlertIcon } from '../../../components/SystemAlertBanner/SystemAlertIcon';
import { NotificationBell } from '../../notifications/centre/NotificationBell';
import { PublishedTitleBoundary } from './PublishedTitleBoundary';
import { useActiveNavLabel } from './useActiveNavLabel';

/** The mobile top bar: the title and back action of the page's main header, or else the current entry's label. */
export function MobileAppBar() {
  const { t } = useTranslations({ en, de });
  const page = usePublishedPageTitle();
  const navLabel = useActiveNavLabel();
  const { pathname } = useLocation();
  const fallbackTitle = navLabel ?? 'Attraccess';

  return (
    // Not a <header>: outside <main> that would be a banner landmark, empty for screen readers whenever the bar shows
    // only a published title, which they read in the page's own heading.
    <div
      // Floating UI at the top of the screen reads this to sit below the bar (styles.css).
      data-mobile-app-bar
      className="flex h-12 shrink-0 items-center border-b border-separator bg-surface pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
      data-cy="mobile-app-bar"
    >
      {page?.onBack && (
        <Button
          variant="ghost"
          isIconOnly
          className="ml-0.5 size-11 shrink-0 [--ring-offset-width:0px]"
          aria-label={t('back')}
          onPress={page.onBack}
          data-cy="back-button"
        >
          <ArrowLeft className="size-5" />
        </Button>
      )}
      {/* The page keeps its own heading for screen readers, so the copy of a published title is hidden from them.
          A title node such as "name + chip" is laid out inline, so that the whole line truncates. One that marks its
          name with data-title-text truncates only that, so what follows the name stays visible. */}
      <div
        className={`min-w-0 flex-1 truncate pr-3.5 text-[17px] font-bold [&>span]:inline [&>span>*]:ml-2 [&>span>*]:align-middle [&>span:has(>[data-title-text])]:flex [&>span:has(>[data-title-text])]:items-center [&>span>[data-title-text]]:ml-0 [&>span>[data-title-text]]:min-w-0 [&>span>[data-title-text]]:truncate [&>span:has(>[data-title-text])>:not([data-title-text])]:shrink-0 ${page?.onBack ? 'pl-1' : 'pl-3.5'}`}
        aria-hidden={page ? true : undefined}
        data-cy="mobile-app-bar-title"
      >
        {page ? (
          <PublishedTitleBoundary key={pathname} fallback={fallbackTitle}>
            {page.title}
          </PublishedTitleBoundary>
        ) : (
          fallbackTitle
        )}
      </div>
      <SystemAlertIcon className="size-11 shrink-0 [--ring-offset-width:0px]" />
      <NotificationBell className="mr-0.5 size-11 shrink-0 [--ring-offset-width:0px]" />
    </div>
  );
}
