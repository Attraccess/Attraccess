import { ActionCard } from './components/ActionCard';
import { ControlCards } from './components/ControlCards';
import { TodayStrip } from './components/TodayStrip';
import { LegacySections } from './components/LegacySections';
import { ManagerRegion } from './components/ManagerRegion';
import { SummaryGrid } from './components/SummaryGrid';
import { useOverviewSections } from './model/useOverviewSections';
import type { SectionZone } from './model/types';

const GRID_ZONES: SectionZone[] = ['schedule', 'reference', 'you'];

/** Phone layout: the action card at full size, everything else as summary cards that open bottom sheets. */
export function PhoneOverview() {
  const { sections, resourceId } = useOverviewSections();
  const cards = sections.filter((section) => !section.isLegacy && GRID_ZONES.includes(section.zone));
  // This week, Before you start, You, then what plugins add.
  const rank = (section: (typeof cards)[number]) =>
    section.zone === 'schedule' ? 0 : section.plugin ? 3 : section.zone === 'reference' ? 1 : 2;
  const ordered = [...cards].sort((a, b) => rank(a) - rank(b));

  return (
    <div className="flex flex-col gap-3">
      <ActionCard />
      <ControlCards />
      <TodayStrip resourceId={resourceId} />
      <SummaryGrid sections={ordered} />
      <LegacySections />
      <ManagerRegion />
    </div>
  );
}
