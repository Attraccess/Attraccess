import { Card } from '@heroui/react';
import { FLOW_STEPS } from '../commissioning/StepIndicator';
import { useMatterTranslations } from '../i18n';

/** The commissioning flow's steps under their step-indicator labels, for a tab that cannot run the flow yet. */
export function CommissioningStepsCard() {
  const { t } = useMatterTranslations();
  return (
    <Card data-cy="matter-commissioning-steps">
      <Card.Header>
        <Card.Title>{t('commissioning.stepsTitle')}</Card.Title>
      </Card.Header>
      <Card.Content>
        <ol className="mt:flex mt:list-decimal mt:flex-col mt:gap-3 mt:pl-5">
          {FLOW_STEPS.map((step) => (
            <li key={step}>
              <span className="mt:font-medium">{t(`commissioning.flow.${step}`)}</span>
              <span className="mt:block mt:text-sm mt:text-muted">{t(`commissioning.steps.${step}.text`)}</span>
            </li>
          ))}
        </ol>
      </Card.Content>
    </Card>
  );
}
