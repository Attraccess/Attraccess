import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';

/**
 * Uninstalling the plugin deletes the fabric for good: said where the fabric is shown and where it is created, in the
 * same words. `dataCy` tells the two apart when both are on screen.
 */
export function UninstallWarning({ dataCy = 'matter-uninstall-warning' }: Readonly<{ dataCy?: string }>) {
  const { t } = useMatterTranslations();
  return (
    <StatusAlert status="danger" title={t('fabric.uninstall.title')} data-cy={dataCy}>
      <span className="mt:block mt:font-semibold">{t('fabric.uninstall.text')}</span>
      <span className="mt:block">{t('fabric.uninstall.keeps')}</span>
    </StatusAlert>
  );
}
