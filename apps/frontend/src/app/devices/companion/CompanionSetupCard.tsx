import {
  Accordion,
  AccordionBody,
  AccordionHeading,
  AccordionIndicator,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
  Card,
} from '@heroui/react';
import { useCompanionTranslations } from './useCompanionTranslations';

const SETUP_STEPS = ['download', 'run', 'url', 'register', 'name', 'flow'] as const;

export function CompanionSetupCard() {
  const { t } = useCompanionTranslations();
  return (
    <Card>
      <Card.Header className="flex flex-col items-start gap-1">
        <Card.Title className="text-base" render={({ children, ...props }) => <h2 {...props}>{children}</h2>}>
          {t('setup.title')}
        </Card.Title>
        <Card.Description>{t('setup.subtitle')}</Card.Description>
      </Card.Header>
      <Card.Content>
        <Accordion>
          {SETUP_STEPS.map((step, idx) => (
            <AccordionItem key={step} id={step} aria-label={t(`setup.steps.${step}.title`)}>
              <AccordionHeading>
                <AccordionTrigger>
                  <span className="flex items-center gap-3">
                    <span className="flex items-center justify-center size-7 rounded-full bg-accent-soft text-accent-soft-foreground text-xs font-semibold shrink-0">
                      {idx + 1}
                    </span>
                    {t(`setup.steps.${step}.title`)}
                  </span>
                  <AccordionIndicator />
                </AccordionTrigger>
              </AccordionHeading>
              <AccordionPanel>
                <AccordionBody>
                  <p className="text-sm text-muted ml-10">{t(`setup.steps.${step}.description`)}</p>
                </AccordionBody>
              </AccordionPanel>
            </AccordionItem>
          ))}
        </Accordion>
      </Card.Content>
    </Card>
  );
}
