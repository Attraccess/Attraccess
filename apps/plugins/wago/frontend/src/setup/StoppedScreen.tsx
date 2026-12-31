import { Button } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../i18n';

export function StoppedScreen({ erased, onRestart }: { erased: boolean; onRestart: () => void }) {
  const { t } = useWagoTranslations();
  return (
    <div className="wg:flex wg:max-w-xl wg:flex-col wg:items-start wg:gap-3">
      <h2 className="wg:text-lg wg:font-semibold">{t('setup.stopped.title')}</h2>
      <p>{t(erased ? 'setup.stopped.erased' : 'setup.stopped.unchanged')}</p>
      <Button onPress={onRestart}>{t('setup.stopped.again')}</Button>
    </div>
  );
}
