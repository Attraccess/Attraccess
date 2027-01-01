import { Button } from '@attraccess/plugins-frontend-ui';
import { CircleCheckIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { SetupView } from '../../../shared/setup';
import { useWagoTranslations } from '../i18n';
import { ScreenTitle } from './ScreenTitle';

/** The controller is usable; what is left is telling Attraccess what is connected to it. */
export function DoneScreen({ setup, onAdded }: { setup: SetupView; onAdded: (deviceId: string) => void }) {
  const { t } = useWagoTranslations();
  const navigate = useNavigate();
  const { controllerId } = setup;
  return (
    <div className="wg:flex wg:max-w-xl wg:flex-col wg:gap-4">
      <CircleCheckIcon aria-hidden className="wg:size-10 wg:text-success" />
      <ScreenTitle>{t('setup.finished.title', { name: setup.name })}</ScreenTitle>
      <p>{t('setup.finished.text')}</p>
      {controllerId !== null && (
        <div className="wg:flex wg:justify-end wg:gap-2">
          <Button variant="secondary" onPress={() => onAdded(String(controllerId))}>
            {t('setup.finished.later')}
          </Button>
          <Button onPress={() => navigate(`/devices/wago/${controllerId}/configuration`)}>
            {t('setup.finished.connections')}
          </Button>
        </div>
      )}
    </div>
  );
}
