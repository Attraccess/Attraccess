import { Button } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../i18n';
import { ScreenTitle } from './ScreenTitle';

interface NothingFoundProps {
  onEnterAddress: () => void;
  onSearchAgain: () => void;
}

/** What to check when the search saw no controller. */
export function NothingFound({ onEnterAddress, onSearchAgain }: NothingFoundProps) {
  const { t } = useWagoTranslations();
  return (
    <div className="wg:flex wg:flex-col wg:gap-3">
      <ScreenTitle>{t('setup.none.title')}</ScreenTitle>
      <ul className="wg:list-disc wg:pl-5 wg:text-muted">
        <li>{t('setup.none.power')}</li>
        <li>{t('setup.none.cable')}</li>
        <li>{t('setup.none.network')}</li>
        <li>{t('setup.none.boot')}</li>
      </ul>
      <div className="wg:flex wg:flex-wrap wg:gap-2">
        <Button variant="secondary" onPress={onEnterAddress}>
          {t('setup.none.enterAddress')}
        </Button>
        <Button onPress={onSearchAgain}>{t('setup.none.again')}</Button>
      </div>
    </div>
  );
}
