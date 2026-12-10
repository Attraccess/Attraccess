import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceIntroducersList } from '../../../../../components/ResourceIntroducersList';
import { ResourceIntroducerType } from '@attraccess/react-query-client';
import { AskForIntroductionButton } from './AskForIntroductionButton';
import { ReadSafetyRulesButton } from './ReadSafetyRulesButton';
import en from './translations/en.json';
import de from './translations/de.json';

interface IntroductionRequiredDisplayProps {
  resourceId: number;
}

export function IntroductionRequiredDisplay({ resourceId }: Readonly<IntroductionRequiredDisplayProps>) {
  const { t } = useTranslations({ en, de });

  return (
    <div className="space-y-4">
      <Alert status="warning">
        <AlertStatusIcon status="warning" />
        <AlertContent>
          <AlertTitle>{t('title')}</AlertTitle>
          <AlertDescription>{t('needsIntroduction')}</AlertDescription>
        </AlertContent>
      </Alert>

      <ResourceIntroducersList
        resourceId={resourceId}
        title={t('availableIntroducers')}
        type={ResourceIntroducerType.INTRODUCER}
      />

      <div className="flex flex-wrap items-center gap-2">
        <AskForIntroductionButton resourceId={resourceId} />
        <ReadSafetyRulesButton resourceId={resourceId} />
      </div>
    </div>
  );
}
