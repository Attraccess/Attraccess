import { cn } from '@heroui/react';
import { ActionCard } from './components/ActionCard';
import { ControlCards } from './components/ControlCards';
import { TodayStrip } from './components/TodayStrip';
import { LegacySections } from './components/LegacySections';
import { ManagerRegion } from './components/ManagerRegion';
import { SectionCard } from './components/SectionCard';
import { useOverviewSections } from './model/useOverviewSections';

/**
 * Two columns from the `@4xl` container width: action, week and reference on the left, the manager region and
 * "You" on the right. Narrower, the wrappers dissolve and `order-*` gives action, region, week, reference, You.
 */
export function DesktopOverview() {
  const { sections, hasManagerRegion, resourceId } = useOverviewSections();
  const cards = sections.filter((section) => !section.isLegacy);
  const schedule = cards.filter((section) => section.zone === 'schedule');
  const reference = cards.filter((section) => section.zone === 'reference');
  const you = cards.filter((section) => section.zone === 'you');

  // A side column with nothing of its own takes the reference cards, or else the week: no column stays empty.
  const sideIsEmpty = !hasManagerRegion && !you.length;
  const borrowed = sideIsEmpty ? (reference.length ? reference : schedule) : [];
  const keep = (section: (typeof cards)[number]) => !borrowed.includes(section);
  const hasSide = !sideIsEmpty || borrowed.length > 0;

  return (
    <div className="@container">
      <div
        className={cn(
          'flex flex-col gap-5',
          hasSide && '@4xl:grid @4xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] @4xl:items-start',
        )}
      >
        <div className={cn('contents', hasSide && '@4xl:flex @4xl:min-w-0 @4xl:flex-col @4xl:gap-5')}>
          <div className="order-1 flex flex-col gap-3">
            <ActionCard />
            <ControlCards />
            <TodayStrip resourceId={resourceId} />
          </div>
          {schedule.filter(keep).length > 0 && (
            <div className="order-3 flex flex-col gap-5">
              {schedule.filter(keep).map((section) => (
                <SectionCard key={section.key} section={section} />
              ))}
            </div>
          )}
          {reference.filter(keep).length > 0 && (
            <div className="order-4 flex flex-col gap-5">
              {reference.filter(keep).map((section) => (
                <SectionCard key={section.key} section={section} />
              ))}
            </div>
          )}
          <LegacySections className="order-6" />
        </div>
        {hasSide && (
          <div className="contents @4xl:flex @4xl:min-w-0 @4xl:flex-col @4xl:gap-5">
            {hasManagerRegion && (
              <div className="order-2">
                <ManagerRegion />
              </div>
            )}
            {[...you, ...borrowed].length > 0 && (
              <div className="order-5 flex flex-col gap-5">
                {[...you, ...borrowed].map((section) => (
                  <SectionCard key={section.key} section={section} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
