import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './PluginRouteFailure.de.json';
import en from './PluginRouteFailure.en.json';

/** Shown instead of a plugin page that crashed. */
export function PluginRouteFailure() {
  const { t } = useTranslations({ en, de });

  return (
    <div className="flex items-center justify-center p-8 text-center text-sm text-danger" role="alert">
      {t('failed')}
    </div>
  );
}
