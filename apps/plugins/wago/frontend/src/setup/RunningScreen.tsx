import { Alert, ProgressBar, Spinner } from '@heroui/react';
import { CheckIcon, CircleIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SETUP_STEPS, type SetupView } from '../../../shared/setup';
import { useWagoTranslations } from '../i18n';
import { setupProgress } from './progress';
import { ScreenTitle } from './ScreenTitle';

/** The wait: a bar that never goes back, the four steps and the way to stop. */
export function RunningScreen({ setup, stop }: { setup: SetupView; stop: ReactNode }) {
  const { t } = useWagoTranslations();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);
  const current = setupProgress(setup, Math.max(now, Date.parse(setup.stepStartedAt)));
  // A resumed attempt goes through earlier steps again; the bar keeps what it has shown.
  const shown = useRef(current);
  if (current.percent > shown.current.percent) shown.current = current;
  const { percent, minutes } = shown.current;
  const index = SETUP_STEPS.indexOf(setup.step);

  if (setup.stopping)
    return (
      <div className="wg:flex wg:max-w-xl wg:flex-col wg:gap-4">
        <ScreenTitle>{t('setup.running.title', { name: setup.name })}</ScreenTitle>
        <div role="status" className="wg:flex wg:items-center wg:gap-3">
          <Spinner size="sm" aria-hidden />
          {t('setup.running.stopping')}
        </div>
      </div>
    );

  return (
    <div className="wg:flex wg:max-w-xl wg:flex-col wg:gap-4">
      <ScreenTitle>{t('setup.running.title', { name: setup.name })}</ScreenTitle>
      <ProgressBar aria-label={t('setup.running.progress')} value={percent}>
        <ProgressBar.Track>
          <ProgressBar.Fill />
        </ProgressBar.Track>
      </ProgressBar>
      <p>{minutes > 1 ? t('setup.running.minutes', { count: minutes }) : t('setup.running.almost')}</p>
      <ol className="wg:flex wg:flex-col wg:gap-2">
        {SETUP_STEPS.map((step, position) => (
          <li
            key={step}
            aria-current={position === index ? 'step' : undefined}
            className="wg:flex wg:items-center wg:gap-3"
          >
            {position < index ? (
              <CheckIcon aria-label={t('setup.running.done')} className="wg:size-4 wg:text-success" />
            ) : position === index ? (
              <Spinner size="sm" aria-label={t('setup.running.current')} />
            ) : (
              <CircleIcon aria-hidden className="wg:size-4 wg:text-muted" />
            )}
            <span className={position > index ? 'wg:text-muted' : undefined}>{t(`setup.running.steps.${step}`)}</span>
          </li>
        ))}
      </ol>
      <Alert>
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{t('setup.running.leave')}</Alert.Description>
        </Alert.Content>
      </Alert>
      <div className="wg:flex wg:justify-end">{stop}</div>
    </div>
  );
}
