import { ReactNode, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button, cn } from '@heroui/react';
import { useTranslations } from '../../i18n';
import { PageAction, PageHeaderActions } from './actions';
import { usePageHeaderAccessory } from './accessory';
import { usePageHeaderTitle } from './usePageHeaderTitle';

export type {
  PageAction,
  PageActionPress,
  PageActionRender,
  PageActionTriggerProps,
  PageActionVariant,
} from './actions';
export { PageHeaderActions } from './actions';
export { PageHeaderAccessoryProvider, type PageHeaderAccessoryProviderProps } from './accessory';
export { PageHeaderTitleProvider } from './PageHeaderTitleProvider';
export { usePublishedPageTitle } from './usePublishedPageTitle';
export type { PublishedPageTitle } from './pageHeaderTitleContext';

interface PageHeaderProps {
  title: string | ReactNode;
  subtitle?: string | ReactNode;
  backTo?: string;
  onBack?: () => void;
  /** Shown beside the back arrow, naming where it goes, such as "Add device". Without it the arrow stands alone. */
  backLabel?: string;
  actions?: PageAction[];
  maxVisibleActions?: number;
  moreActionsLabel?: string;
  icon?: ReactNode;
  noMargin?: boolean;
  thumbnailSrc?: string;
  thumbnailAlt?: string;
  /** `view-transition-name` of the thumbnail or icon and of the title, for a page transition that morphs them. */
  thumbnailTransitionName?: string;
  titleTransitionName?: string;
}

export function PageHeader({
  title,
  subtitle,
  backTo,
  onBack,
  backLabel,
  actions,
  maxVisibleActions,
  moreActionsLabel,
  icon,
  noMargin,
  thumbnailSrc,
  thumbnailAlt,
  thumbnailTransitionName,
  titleTransitionName,
}: Readonly<PageHeaderProps>) {
  const { t } = useTranslations({ en: { back: 'Go back' }, de: { back: 'Zurück' } });
  const navigate = useNavigate();
  const headerRef = useRef<HTMLDivElement>(null);
  const Accessory = usePageHeaderAccessory(headerRef);
  // `vtBack` tells the host's page transitions that this is a back navigation (the page slides back), wherever it goes.
  const goBack =
    backTo || onBack ? () => (backTo ? navigate(backTo, { state: { vtBack: true } }) : onBack?.()) : undefined;
  // The main header's title and back button move into the host's bar below md.
  const isInTitleBar = usePageHeaderTitle(headerRef, title, goBack);

  const hasActions = !!actions && actions.some((a) => !a.isHidden);

  // With the title in the host's bar, a header without other content must not leave a gap behind.
  const hasOnlyActionsBelowMd = isInTitleBar && !subtitle && !icon && !thumbnailSrc;
  const isEmptyBelowMd = hasOnlyActionsBelowMd && !hasActions;

  return (
    <div
      ref={headerRef}
      className={cn(
        'flex items-center w-full justify-between mb-8 flex-wrap gap-4',
        noMargin && 'mb-0',
        // Wrapped actions would otherwise sit a row gap below the empty title column.
        hasOnlyActionsBelowMd && 'max-md:gap-y-0',
        // The accessory may render nothing, so only a filled actions row keeps a margin. Without one the header also
        // leaves the layout flow (the heading stays for screen readers), or a parent's gap would still apply to it.
        isEmptyBelowMd && 'max-md:mb-0 max-md:not-has-[[data-page-header-actions]:not(:empty)]:sr-only',
        isEmptyBelowMd && !noMargin && 'max-md:has-[[data-page-header-actions]:not(:empty)]:mb-4',
      )}
    >
      <div className="flex items-center min-w-0">
        {goBack && (
          <Button
            variant="ghost"
            onPress={goBack}
            isIconOnly={!backLabel}
            aria-label={backLabel ? undefined : t('back')}
            className={cn('mr-4', isInTitleBar && 'max-md:hidden')}
            data-cy="back-button"
          >
            <ArrowLeft className="w-6 h-6" />
            {backLabel}
          </Button>
        )}
        <div className="flex-shrink flex flex-col">
          {(icon || thumbnailSrc) && (
            <div className="mr-2" style={{ viewTransitionName: thumbnailTransitionName }}>
              {icon}
              {thumbnailSrc && (
                <img
                  className="object-contain rounded-lg"
                  height={48}
                  width={48}
                  src={thumbnailSrc}
                  alt={thumbnailAlt}
                />
              )}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-start gap-2 ">
            <h1
              className={cn('text-2xl font-semibold tracking-tight wrap-anywhere', isInTitleBar && 'max-md:sr-only')}
              style={
                titleTransitionName ? { viewTransitionName: titleTransitionName, width: 'fit-content' } : undefined
              }
            >
              {title}
            </h1>
          </div>

          {subtitle &&
            (typeof subtitle === 'string' ? (
              <p className="mt-1 text-sm text-muted">{subtitle}</p>
            ) : (
              <div className="mt-1 text-sm text-muted">{subtitle}</div>
            ))}
        </div>
      </div>

      {(hasActions || Accessory) && (
        // empty:hidden: the accessory may decide to render nothing on this page.
        <div className="flex items-center gap-2 flex-wrap empty:hidden" data-page-header-actions>
          {Accessory && <Accessory />}
          {hasActions && (
            <PageHeaderActions
              actions={actions as PageAction[]}
              maxVisible={maxVisibleActions}
              moreLabel={moreActionsLabel}
            />
          )}
        </div>
      )}
    </div>
  );
}
