import { useLayoutEffect, useRef } from 'react';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useInfo } from '@attraccess/react-query-client';
import en from './en.json';
import de from './de.json';

/** How often the banner asks whether a development license is still in use, so it follows one added or expiring. */
export const DEVELOPMENT_LICENSE_POLL_MS = 60_000;

/**
 * The banner's height, published on the root element. Full-height layouts size themselves against `--vvh`, which
 * subtracts it (styles.css, viewport-height.ts), and UI fixed to the top of the screen moves below it.
 */
export const DEVELOPMENT_LICENSE_BANNER_HEIGHT = '--development-license-banner-height';

/**
 * Shows every visitor, signed in or not, on every page that this instance runs on a development (TEST) license. It
 * cannot be dismissed: it stays as long as the API reports one, so running such a build in production hurts. A failed
 * refetch keeps the last answer (react-query keeps `data`), so the banner does not flicker away during an outage; it
 * goes only when the API says so.
 */
export function DevelopmentLicenseBanner() {
  const { t } = useTranslations({ en, de });
  const { data } = useInfo({}, undefined, {
    refetchInterval: DEVELOPMENT_LICENSE_POLL_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const shown = data?.developmentLicense === true;
  const ref = useRef<HTMLDivElement>(null);

  // Before paint: the full-height layouts make room in the same frame the banner appears.
  useLayoutEffect(() => {
    const banner = ref.current;
    if (!shown || !banner) return;
    const root = document.documentElement.style;
    const publish = () => root.setProperty(DEVELOPMENT_LICENSE_BANNER_HEIGHT, `${banner.offsetHeight}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(banner);
    return () => {
      observer?.disconnect();
      root.removeProperty(DEVELOPMENT_LICENSE_BANNER_HEIGHT);
    };
  }, [shown]);

  if (!shown) return null;

  return (
    <div ref={ref} className="pt-[env(safe-area-inset-top)] bg-danger-soft">
      <Alert
        status="danger"
        role="alert"
        className="rounded-none border-b border-danger/40 bg-danger-soft shadow-none"
        data-cy="development-license-banner"
      >
        <AlertStatusIcon status="danger" />
        <AlertContent>
          <AlertTitle>{t('title')}</AlertTitle>
          <AlertDescription className="line-clamp-2 sm:line-clamp-none">{t('description')}</AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}
