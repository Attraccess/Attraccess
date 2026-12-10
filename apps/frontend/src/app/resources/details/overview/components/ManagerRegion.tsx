import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useOverviewSections } from '../model/useOverviewSections';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { AttentionCard } from './AttentionCard';
import { AttentionQuoteCard } from './AttentionQuoteCard';
import { SummaryGrid } from './SummaryGrid';

/** "Running this machine": what needs attention, then the manager tiles. */
export function ManagerRegion() {
  const { t } = useTranslations({ en, de });
  const { sections, hasManagerRegion, isPhone } = useOverviewSections();
  if (!hasManagerRegion) return null;

  return (
    <section className="flex flex-col gap-2.5 rounded-xl bg-accent-soft p-2.5" data-cy="resource-manager-region">
      <h2 className="px-1.5 pt-0.5 text-sm font-semibold text-accent-soft-foreground">
        {t('manager.title')} <span className="text-xs font-normal text-muted">· {t('manager.note')}</span>
      </h2>
      {isPhone ? <AttentionQuoteCard /> : <AttentionCard />}
      <SummaryGrid sections={sections.filter((section) => section.zone === 'manage')} />
    </section>
  );
}
