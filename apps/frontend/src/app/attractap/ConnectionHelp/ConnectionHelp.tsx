import { Button, PageHeader } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { useState } from 'react';
import type { ReaderFinding, SiteFinding } from './findings';
import { HelpResult } from './HelpResult';
import { ReaderCheck } from './ReaderCheck';
import { SiteTest } from './SiteTest';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const STEPS = ['site', 'reader', 'result'] as const;
const NEXT_ACTIONS = ['actions.checkReader', 'actions.showResult'] as const;

/** Leads somebody without technical knowledge to why an Attractap does not connect, in three steps. */
export function ConnectionHelp() {
  const { t } = useConnectionHelpTranslations();
  const [index, setIndex] = useState(0);
  const [site, setSite] = useState<SiteFinding | null>(null);
  const [reader, setReader] = useState<ReaderFinding | null>(null);
  const step = STEPS[index];

  const restart = () => {
    setSite(null);
    setReader(null);
    setIndex(0);
  };

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} backTo="/attractap/readers" />
      <Card className="max-w-3xl">
        <Card.Header>
          <Card.Description>{t('step', { step: index + 1 })}</Card.Description>
          <Card.Title>{t(`${step}.title`)}</Card.Title>
        </Card.Header>
        <Card.Content>
          {step === 'site' && <SiteTest finding={site} onFinding={setSite} />}
          {step === 'reader' && <ReaderCheck finding={reader} onFinding={setReader} />}
          {step === 'result' && <HelpResult site={site} reader={reader} />}
        </Card.Content>
        <Card.Footer className="flex flex-wrap justify-between gap-2">
          {index > 0 ? (
            <Button variant="tertiary" onPress={() => setIndex(index - 1)}>
              {t('actions.back')}
            </Button>
          ) : (
            <span />
          )}
          {step === 'result' ? (
            <Button variant="secondary" onPress={restart}>
              {t('actions.restart')}
            </Button>
          ) : (
            <Button
              variant={step === 'site' && !site ? 'secondary' : 'primary'}
              onPress={() => setIndex(index + 1)}
              data-cy="connection-help-next"
            >
              {t(NEXT_ACTIONS[index])}
            </Button>
          )}
        </Card.Footer>
      </Card>
    </>
  );
}
