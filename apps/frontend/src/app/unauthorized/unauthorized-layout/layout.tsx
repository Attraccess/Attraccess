import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { AttraccessLogo } from '@attraccess/ui';
import React, { useContext, useLayoutEffect } from 'react';
import { KeyRound, Users, Wrench } from 'lucide-react';
import { SignedOutControls } from '../../../components/SignedOutControls';
import { OwnPageLayoutContext } from '../../layout/OwnPageLayoutContext';
import en from './en.json';
import de from './de.json';

interface UnauthorizedLayoutProps {
  children: React.ReactNode;
}

export function UnauthorizedLayout({ children }: UnauthorizedLayoutProps) {
  const { t } = useTranslations({
    en,
    de,
  });

  // Inside the signed-out app layout (sign-in, first-time setup), that layout then leaves out its controls and margin.
  const setHasOwnLayout = useContext(OwnPageLayoutContext);
  useLayoutEffect(() => {
    setHasOwnLayout?.(true);
    return () => setHasOwnLayout?.(false);
  }, [setHasOwnLayout]);

  // A size container: the picture panel fits itself to the height that is really visible (below banners, for example).
  return (
    <div className="[container-type:size] h-[var(--vvh,100dvh)] overflow-y-auto bg-background border-t-4 border-accent max-lg:[:root:has([data-install-banner])_&]:pb-[calc(10rem+env(safe-area-inset-bottom))] max-lg:[:root:has([data-install-banner])_&]:scroll-pb-[calc(10rem+env(safe-area-inset-bottom))]">
      <div className="flex min-h-full">
        <div
          className="dark sticky top-0 self-start min-h-[100cqh] isolate hidden lg:flex lg:w-1/2 flex-col justify-between bg-background text-foreground border-r border-separator p-12 xl:p-16 [@container_(max-height:50rem)]:p-8"
          data-cy="unauthorized-picture-panel"
        >
          <img
            src="/login-wallpaper-RAL5020.png"
            alt=""
            className="absolute inset-0 -z-20 h-full w-full object-cover object-left-bottom"
          />
          <div className="absolute inset-0 -z-10 bg-black/60" aria-hidden />
          <AttraccessLogo className="h-12 w-auto self-start" />
          <div className="py-12 [@container_(max-height:50rem)]:py-6 max-w-lg">
            <p className="text-xs font-semibold uppercase tracking-widest text-accent mb-6 [@container_(max-height:50rem)]:mb-4">
              {t('eyebrow')}
            </p>
            <h2 className="text-5xl xl:text-6xl leading-tight font-semibold tracking-tight mb-6 [@container_(max-height:50rem)]:text-4xl [@container_(max-height:50rem)]:mb-4">
              {t('title')}
            </h2>
            <p className="text-lg leading-relaxed text-foreground">{t('subtitle')}</p>
          </div>
          <div className="flex items-end justify-between gap-8">
            <div className="space-y-4 py-6 border-t border-separator flex-1 text-sm font-medium">
              <p className="flex items-center gap-3">
                <KeyRound className="size-5 text-accent" aria-hidden />
                {t('access')}
              </p>
              <p className="flex items-center gap-3">
                <Wrench className="size-5 text-accent" aria-hidden />
                {t('resources')}
              </p>
              <p className="flex items-center gap-3">
                <Users className="size-5 text-accent" aria-hidden />
                {t('community')}
              </p>
            </div>
            <img
              src="/logo.png"
              alt=""
              width={100}
              height={200}
              className="h-48 [@container_(max-height:50rem)]:h-32 w-auto"
            />
          </div>
        </div>

        <main
          className="relative w-full lg:w-1/2 flex items-start lg:items-center justify-center p-6 pt-[calc(1.5rem+var(--page-top-inset))] sm:p-12 lg:p-16"
          data-cy="unauthorized-form-column"
        >
          <div className="w-full max-w-md space-y-8">
            {/* From lg up the panel shows the logo, and the controls sit in the top right corner of this column. */}
            <div className="flex items-center justify-between gap-2 lg:contents">
              {/* min-w-0: the logo gives way when the controls need the room on a narrow phone. */}
              <AttraccessLogo className="h-12 w-auto min-w-0 lg:hidden" />
              <SignedOutControls className="lg:absolute lg:top-[calc(0.75rem+var(--page-top-inset))] lg:right-4" />
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
