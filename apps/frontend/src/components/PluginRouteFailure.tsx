import { useTranslations } from '@attraccess/plugins-frontend-ui';

const en = { failed: 'This plugin page failed to load.' };
const de = { failed: 'Diese Plugin-Seite konnte nicht geladen werden.' };

/** Shown instead of a plugin page that crashed. */
export function PluginRouteFailure() {
  const { t } = useTranslations({ en, de });

  return (
    <div className="flex items-center justify-center p-8 text-center text-sm text-danger" role="alert">
      {t('failed')}
    </div>
  );
}
