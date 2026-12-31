import { Button } from '@attraccess/plugins-frontend-ui';
import type { SetupView } from '../../../shared/setup';
import { useWagoTranslations } from '../i18n';
import { ScreenTitle } from './ScreenTitle';

type StoppedScreenProps = Pick<SetupView, 'erased' | 'leftovers'> & { onRestart: () => void };

/** What "Stop setup" left behind. */
export function StoppedScreen({ erased, leftovers, onRestart }: StoppedScreenProps) {
  const { t } = useWagoTranslations();
  const outcome = leftovers ? 'leftovers' : erased ? 'erased' : 'unchanged';
  return (
    <div className="wg:flex wg:max-w-xl wg:flex-col wg:items-start wg:gap-3">
      <ScreenTitle>{t('setup.stopped.title')}</ScreenTitle>
      <p>{t(`setup.stopped.${outcome}`)}</p>
      <Button onPress={onRestart}>{t('setup.stopped.again')}</Button>
    </div>
  );
}
