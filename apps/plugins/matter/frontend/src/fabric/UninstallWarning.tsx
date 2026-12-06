import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';

/** Uninstalling the plugin deletes the fabric for good: said where the fabric is shown. */
export function UninstallWarning() {
  const { t } = useMatterTranslations();
  return (
    <StatusAlert status="danger" title={t('fabric.uninstall.title')} data-cy="matter-uninstall-warning">
      <span className="mt:block mt:font-semibold">{t('fabric.uninstall.text')}</span>
      <span className="mt:block">{t('fabric.uninstall.keeps')}</span>
    </StatusAlert>
  );
}
