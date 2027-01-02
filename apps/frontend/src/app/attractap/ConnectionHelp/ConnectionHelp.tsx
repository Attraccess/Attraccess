import { Button, PageHeader } from '@attraccess/plugins-frontend-ui';
import { useEffect, useRef, useState } from 'react';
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
  const [isReaderOpen, setIsReaderOpen] = useState(false);
  const step = STEPS[index];
  const heading = useRef<HTMLHeadingElement>(null);
  const shownIndex = useRef(index);

  // The button that was pressed may be gone: go on reading at the new step.
  useEffect(() => {
    if (shownIndex.current === index) return;
    shownIndex.current = index;
    heading.current?.focus();
  }, [index]);

  const next = () => {
    setIsReaderOpen(true);
    setIndex(index + 1);
  };

  const restart = () => {
    setSite(null);
    setReader(null);
    setIsReaderOpen(false);
    setIndex(0);
  };

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} backTo="/attractap/readers" />
      <section className="flex max-w-3xl flex-col gap-4">
        <div>
          <p className="text-sm text-muted">{t('step', { step: index + 1 })}</p>
          <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">
            {t(`${step}.title`)}
          </h2>
        </div>
        {step === 'site' && <SiteTest finding={site} onFinding={setSite} />}
        {isReaderOpen && (
          // Stays while another step is shown: it keeps the unlocked reader and goes on following it.
          <div hidden={step !== 'reader'}>
            <ReaderCheck finding={reader} onFinding={setReader} />
          </div>
        )}
        {step === 'result' && <HelpResult site={site} reader={reader} />}
        <div className="flex flex-wrap justify-between gap-2">
          {index > 0 ? (
            <Button variant="tertiary" onPress={() => setIndex(index - 1)}>
              {t('actions.back')}
            </Button>
          ) : (
            <span />
          )}
          {step === 'result' ? (
            <Button key="restart" variant="secondary" onPress={restart}>
              {t('actions.restart')}
            </Button>
          ) : (
            <Button
              key="next"
              variant={step === 'site' && !site ? 'secondary' : 'primary'}
              onPress={next}
              data-cy="connection-help-next"
            >
              {t(NEXT_ACTIONS[index])}
            </Button>
          )}
        </div>
      </section>
    </>
  );
}
