import { useWagoTranslations } from '../../i18n';

/** `failed` is what the operator does next after a failure (see `failureNextStep`), or null while setup runs. */
export function StepHeading({
  step,
  identity,
  failed,
}: {
  step: number;
  identity: boolean;
  failed: 'cleanup' | 'newSession' | 'retry' | null;
}) {
  const { t } = useWagoTranslations();
  return (
    <div>
      <p className="wg:text-sm wg:font-medium">{t('commissioningUI.step', { step: step + 1 })}</p>
      <h2 className="wg:mt-1 wg:text-xl wg:font-semibold">
        {t(
          failed
            ? 'commissioningUI.setupFailed'
            : identity
              ? 'commissioningUI.verifyController'
              : `commissioningUI.steps.${step}.title`,
        )}
      </h2>
      <p className="wg:mt-1 wg:text-sm wg:text-muted">
        {t(
          failed === 'newSession'
            ? 'commissioningUI.newSessionIntro'
            : failed
              ? 'commissioningUI.failureIntro'
              : identity
                ? 'commissioningUI.isolatedConnectionHint'
                : `commissioningUI.steps.${step}.description`,
        )}
      </p>
    </div>
  );
}
